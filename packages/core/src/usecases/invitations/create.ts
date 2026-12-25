// Invitar al workspace (PRD §6.3–§6.4, §5.6; FLUJO §3 y §17): owner y admin, con sesión. Por rol
// (admin o member) o como guest con un grant sobre un proyecto o una tarea de ese workspace.
// Volver a invitar al mismo email sustituye su invitación pendiente: el email que sale lleva
// siempre los datos vigentes (H5). Si ya es guest, el grant se suma sin invitación; si ya es
// owner, admin o member, no se crea nada.
import { and, eq, inArray, sql } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { lockWorkspaceForWrite, resolveGrantTarget } from "../../auth/resolve";
import { invitation, member, user } from "../../db/schema/auth";
import { Conflict, Forbidden, Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { addGrant } from "../../grants/add";
import { lockInvitee } from "../../invitations/lock";
import { type InvitationEmail, invitationMessage } from "../../invitations/message";
import {
  type GrantSpec,
  grantSpec,
  INVITATION_TTL_DAYS,
  invitationEmail,
  invitationRole,
} from "../../schemas/invitation";
import { writeUseCase } from "../define";

export type CreateInvitationResult =
  | { outcome: "invited"; invitationId: string; email: InvitationEmail }
  | { outcome: "granted"; userId: string };

export const createInvitation = writeUseCase(
  "invitations.create",
  async (
    { tx, emit },
    input: {
      actor: Actor;
      workspaceId: string;
      email: string;
      role: string;
      grant?: unknown;
      /** Antes de crear una invitación, que mandará un email: si lanza, no se crea. Dar acceso a
       * quien ya es guest no manda ninguno y no pasa por aquí. */
      reserveEmail?: () => Promise<void>;
    },
  ): Promise<CreateInvitationResult> => {
    const { actor } = input;
    const workspace = await lockWorkspaceForWrite(tx, input.workspaceId, "manage");
    await authorize(tx, actor, "members.manage", workspace);
    if (actor.via !== "session") throw new Forbidden("workspace", "members.manage");
    const workspaceId = workspace.workspaceId;

    const email = invitationEmail.safeParse(input.email);
    if (!email.success) throw new Invalid("email_invalid", ["email"]);
    const role = invitationRole.safeParse(input.role);
    if (!role.success) throw new Invalid("role_invalid", ["role"]);
    let grant: GrantSpec | null = null;
    if (role.data === "guest") {
      // Un guest sin grant no vería nada: invitar como guest es siempre a un recurso.
      const parsed = grantSpec.safeParse(input.grant);
      if (!parsed.success) throw new Invalid("grant_invalid", ["grant"]);
      // Un recurso de otro workspace (o inexistente) no es visible desde este: 404.
      if ((await resolveGrantTarget(tx, parsed.data)) !== workspaceId) {
        throw new NotFound("grant_target");
      }
      grant = parsed.data;
    } else if (input.grant !== undefined && input.grant !== null) {
      throw new Invalid("grant_only_guest", ["grant"]);
    }

    // Una operación a la vez por invitado: dos admins a la vez no dejan dos enlaces, y una
    // aceptación en curso termina antes de decidir si ya es miembro.
    await lockInvitee(tx, workspaceId, email.data);
    // Bloquea la membresía: quitarla o cambiar su rol espera, y así borra el grant que se suma.
    const [existing] = await tx
      .select({ userId: member.userId, role: member.role })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, workspaceId), eq(user.email, email.data)))
      .for("update", { of: member });
    if (existing !== undefined) {
      if (grant === null || existing.role !== "guest") throw new Conflict("already_member");
      const added = await addGrant(tx, {
        userId: existing.userId,
        workspaceId,
        grant,
        grantedBy: actor.userId,
      });
      // Las pendientes a ese recurso quedan sustituidas: no pueden dar luego otro nivel.
      const superseded = await tx
        .update(invitation)
        .set({ status: "canceled" })
        .where(
          and(
            eq(invitation.organizationId, workspaceId),
            eq(invitation.email, email.data),
            eq(invitation.status, "pending"),
            sql`lower(${invitation.grant}->>'resourceId') = ${grant.resourceId}`,
            sql`${invitation.grant}->>'resourceType' = ${grant.resourceType}`,
          ),
        )
        .returning({ id: invitation.id });
      for (const row of superseded) {
        await emit({
          type: "invitation.canceled",
          workspaceId,
          actor: eventActor(actor),
          payload: { invitationId: row.id },
        });
      }
      if (!added.changed && superseded.length === 0) throw new Conflict("already_granted");
      if (added.changed) {
        await emit({
          type: "grant.created",
          workspaceId,
          actor: eventActor(actor),
          payload: { userId: existing.userId, ...grant, level: added.level },
        });
      }
      return { outcome: "granted", userId: existing.userId };
    }

    // Pendientes al mismo email que esta sustituye, caducadas incluidas (reenviar las renovaría):
    // todas si es por rol; si es de guest, la del mismo recurso y las caducadas por rol. Una de
    // guest con una vigente por rol choca: esa ya le daría más acceso.
    const pending = await tx
      .select({
        id: invitation.id,
        role: invitation.role,
        grant: invitation.grant,
        live: sql<boolean>`${invitation.expiresAt} > clock_timestamp()`,
      })
      .from(invitation)
      .where(
        and(
          eq(invitation.organizationId, workspaceId),
          eq(invitation.email, email.data),
          eq(invitation.status, "pending"),
        ),
      )
      .for("update");
    const replaced: string[] = [];
    for (const row of pending) {
      if (grant === null) {
        replaced.push(row.id);
        continue;
      }
      if (row.role !== "guest") {
        if (row.live) throw new Conflict("invitation_pending");
        replaced.push(row.id);
        continue;
      }
      const other = grantSpec.safeParse(row.grant);
      if (
        !other.success ||
        (other.data.resourceType === grant.resourceType &&
          other.data.resourceId === grant.resourceId)
      ) {
        replaced.push(row.id);
      }
    }
    if (replaced.length > 0) {
      await tx
        .update(invitation)
        .set({ status: "canceled" })
        .where(inArray(invitation.id, replaced));
    }

    await input.reserveEmail?.();
    const [created] = await tx
      .insert(invitation)
      .values({
        organizationId: workspaceId,
        email: email.data,
        role: role.data,
        status: "pending",
        // Sin `Date` en core: la caducidad la calcula Postgres.
        expiresAt: sql`now() + make_interval(days => ${INVITATION_TTL_DAYS})` as unknown as Date,
        inviterId: actor.userId,
        grant,
      })
      .returning({ id: invitation.id });
    const invitationId = created!.id;
    await emit({
      type: "invitation.created",
      workspaceId,
      actor: eventActor(actor),
      payload: { invitationId, role: role.data, grant, replacedIds: replaced },
    });
    return { outcome: "invited", invitationId, email: await invitationMessage(tx, invitationId) };
  },
);
