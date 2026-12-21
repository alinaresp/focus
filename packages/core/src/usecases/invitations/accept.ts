// Aceptar una invitación (PRD §5.6, TRD §9, D21; FLUJO §4): una sola transacción de `core`, sin
// `auth.api.acceptInvitation`. Valida que esté pendiente, vigente y sea del email de la sesión;
// crea la membresía si no existía (si existe, conserva su rol), suma el grant si es guest, marca la
// invitación como aceptada y emite. Si algo falla, no queda nada.
import { and, eq, sql } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { lockWorkspaceForWrite, resolveGrantTarget } from "../../auth/resolve";
import { type MemberRole, memberRole } from "../../auth/roles";
import { invitation, member, user } from "../../db/schema/auth";
import { Conflict, Forbidden, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { addGrant } from "../../grants/add";
import { lockInvitee } from "../../invitations/lock";
import { uuidOrNull } from "../../schemas/id";
import { type GrantSpec, grantSpec, invitationRole } from "../../schemas/invitation";
import { writeUseCase } from "../define";

export const acceptInvitation = writeUseCase(
  "invitations.accept",
  async ({ tx, emit }, input: { actor: Actor; invitationId: string }) => {
    const { actor } = input;
    // Solo la persona, con su sesión: un token o una automatización nunca aceptan por ella.
    if (actor.via !== "session") throw new NotFound("invitation");
    const invitationId = uuidOrNull(input.invitationId);
    if (invitationId === null) throw new NotFound("invitation");
    // Orden de bloqueo común (workspace, invitado, invitación): primero se mira de qué workspace
    // y email es, sin bloquear; luego se bloquea todo y se vuelve a leer.
    const [target] = await tx
      .select({ workspaceId: invitation.organizationId, email: invitation.email })
      .from(invitation)
      .where(eq(invitation.id, invitationId));
    if (target === undefined) throw new NotFound("invitation");
    await lockWorkspaceForWrite(tx, target.workspaceId, "accept").catch((error: unknown) => {
      throw error instanceof NotFound ? new NotFound("invitation") : error;
    });
    await lockInvitee(tx, target.workspaceId, target.email);
    // Dos aceptaciones de la misma invitación a la vez se ejecutan una tras otra.
    const [row] = await tx
      .select({
        workspaceId: invitation.organizationId,
        email: invitation.email,
        role: invitation.role,
        status: invitation.status,
        grant: invitation.grant,
        inviterId: invitation.inviterId,
        // Hora real, no la del inicio de la transacción: pudo esperar a los candados.
        live: sql<boolean>`${invitation.expiresAt} > clock_timestamp()`,
      })
      .from(invitation)
      .where(eq(invitation.id, invitationId))
      .for("update");
    if (row === undefined) throw new NotFound("invitation");
    const [account] = await tx
      .select({ email: user.email, verified: user.emailVerified })
      .from(user)
      .where(eq(user.id, actor.userId));
    if (account === undefined) throw new NotFound("invitation");
    const sameEmail = account.email.toLowerCase() === row.email;
    if (row.status === "accepted" && sameEmail) throw new Conflict("invitation_already_accepted");
    // Cancelada, caducada, usada o con datos que no cuadran: «ya no es válida».
    if (row.status !== "pending" || !row.live) throw new NotFound("invitation");
    if (!sameEmail || !account.verified) throw new Forbidden("invitation", "invitations.accept");

    const invitedRole = invitationRole.safeParse(row.role ?? "member");
    if (!invitedRole.success) throw new NotFound("invitation");
    let grant: GrantSpec | null = null;
    // Guest siempre con grant y grant solo con guest: lo demás es una fila manipulada.
    if ((invitedRole.data === "guest") !== (row.grant !== null)) throw new NotFound("invitation");
    if (row.grant !== null) {
      // El JSON se vuelve a validar al aceptar: uno manipulado en la base no pasa.
      const parsed = grantSpec.safeParse(row.grant);
      if (!parsed.success || invitedRole.data !== "guest") throw new NotFound("invitation");
      if ((await resolveGrantTarget(tx, parsed.data)) !== row.workspaceId) {
        throw new NotFound("invitation");
      }
      grant = parsed.data;
    }

    const events: Parameters<typeof emit>[0][] = [];
    const eventBase = { workspaceId: row.workspaceId, actor: eventActor(actor) };
    const joined = await tx
      .insert(member)
      .values({ organizationId: row.workspaceId, userId: actor.userId, role: invitedRole.data })
      .onConflictDoNothing({ target: [member.organizationId, member.userId] })
      .returning({ role: member.role });
    let role: MemberRole;
    if (joined.length > 0) {
      role = invitedRole.data;
      events.push({
        ...eventBase,
        type: "member.joined",
        payload: { userId: actor.userId, role: invitedRole.data },
      });
    } else {
      // Bloquea la membresía: quitarla o cambiar su rol espera a que esto confirme, y así borra
      // también el grant que se suma aquí.
      const [current] = await tx
        .select({ role: member.role })
        .from(member)
        .where(and(eq(member.organizationId, row.workspaceId), eq(member.userId, actor.userId)))
        .for("update");
      if (current === undefined) throw new Conflict("membership_changed");
      role = memberRole.parse(current.role);
    }
    // Owner, admin y member ya ven el recurso: el grant solo se suma a un guest.
    if (grant !== null && role === "guest") {
      const added = await addGrant(tx, {
        userId: actor.userId,
        workspaceId: row.workspaceId,
        grant,
        grantedBy: row.inviterId,
      });
      if (added.changed) {
        events.push({
          ...eventBase,
          type: "grant.created",
          payload: { userId: actor.userId, ...grant, level: added.level },
        });
      }
    }
    // Pudo esperar a la membresía: se vuelve a mirar la hora real al marcarla.
    const marked = await tx
      .update(invitation)
      .set({ status: "accepted" })
      .where(and(eq(invitation.id, invitationId), sql`${invitation.expiresAt} > clock_timestamp()`))
      .returning({ id: invitation.id });
    if (marked.length === 0) throw new NotFound("invitation");
    events.push({
      ...eventBase,
      type: "invitation.accepted",
      payload: { invitationId, userId: actor.userId },
    });
    for (const event of events) await emit(event);
    return {
      workspaceId: row.workspaceId,
      role,
      grant:
        grant === null ? null : { resourceType: grant.resourceType, resourceId: grant.resourceId },
    };
  },
);
