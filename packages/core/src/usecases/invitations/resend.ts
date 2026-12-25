// Reenviar una invitación pendiente (PRD §6.3; H5): owner y admin. Vuelve a contar su vigencia y
// devuelve el email con los datos vigentes (rol, workspace y nombre de quien invita), no con los
// de cuando se creó. La API lo envía tras confirmar.
import { and, eq, sql } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { lockWorkspaceForWrite, resolveGrantTarget } from "../../auth/resolve";
import { invitation } from "../../db/schema/auth";
import { Forbidden, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { invitationMessage } from "../../invitations/message";
import { uuidOrNull } from "../../schemas/id";
import { grantSpec, INVITATION_TTL_DAYS, invitationRole } from "../../schemas/invitation";
import { writeUseCase } from "../define";

export const resendInvitation = writeUseCase(
  "invitations.resend",
  async (
    { tx, emit },
    input: {
      actor: Actor;
      workspaceId: string;
      invitationId: string;
      /** Antes de renovarla: si lanza, sigue como estaba y no se manda nada. */
      reserveEmail?: () => Promise<void>;
    },
  ) => {
    const workspace = await lockWorkspaceForWrite(tx, input.workspaceId, "manage");
    await authorize(tx, input.actor, "members.manage", workspace);
    if (input.actor.via !== "session") throw new Forbidden("workspace", "members.manage");
    const invitationId = uuidOrNull(input.invitationId);
    if (invitationId === null) throw new NotFound("invitation");
    const [row] = await tx
      .select({ role: invitation.role, grant: invitation.grant })
      .from(invitation)
      .where(
        and(
          eq(invitation.id, invitationId),
          eq(invitation.organizationId, workspace.workspaceId),
          eq(invitation.status, "pending"),
        ),
      )
      .for("update");
    if (row === undefined) throw new NotFound("invitation");
    // Como al aceptar: una invitación con el grant manipulado o cuyo recurso ya no está en el
    // workspace no se renueva.
    const role = invitationRole.safeParse(row.role ?? "member");
    if (!role.success || (role.data === "guest") !== (row.grant !== null)) {
      throw new NotFound("invitation");
    }
    if (row.grant !== null) {
      const grant = grantSpec.safeParse(row.grant);
      if (!grant.success || (await resolveGrantTarget(tx, grant.data)) !== workspace.workspaceId) {
        throw new NotFound("invitation");
      }
    }
    await input.reserveEmail?.();
    // Pendiente, aunque haya caducado: reenviarla la renueva.
    const renewed = await tx
      .update(invitation)
      .set({
        expiresAt: sql`now() + make_interval(days => ${INVITATION_TTL_DAYS})` as unknown as Date,
      })
      .where(
        and(
          eq(invitation.id, invitationId),
          eq(invitation.organizationId, workspace.workspaceId),
          eq(invitation.status, "pending"),
        ),
      )
      .returning({ id: invitation.id });
    if (renewed.length === 0) throw new NotFound("invitation");
    await emit({
      type: "invitation.resent",
      workspaceId: workspace.workspaceId,
      actor: eventActor(input.actor),
      payload: { invitationId },
    });
    return { invitationId, email: await invitationMessage(tx, invitationId) };
  },
);
