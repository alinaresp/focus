// Reenviar una invitación pendiente (PRD §6.3; H5): owner y admin. Vuelve a contar su vigencia y
// devuelve el email con los datos vigentes (rol, workspace y nombre de quien invita), no con los
// de cuando se creó. La API lo envía tras confirmar.
import { and, eq, sql } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { lockWorkspaceForWrite } from "../../auth/resolve";
import { invitation } from "../../db/schema/auth";
import { Forbidden, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { invitationMessage } from "../../invitations/message";
import { uuidOrNull } from "../../schemas/id";
import { INVITATION_TTL_DAYS } from "../../schemas/invitation";
import { writeUseCase } from "../define";

export const resendInvitation = writeUseCase(
  "invitations.resend",
  async ({ tx, emit }, input: { actor: Actor; workspaceId: string; invitationId: string }) => {
    const workspace = await lockWorkspaceForWrite(tx, input.workspaceId, "manage");
    await authorize(tx, input.actor, "members.manage", workspace);
    if (input.actor.via !== "session") throw new Forbidden("workspace", "members.manage");
    const invitationId = uuidOrNull(input.invitationId);
    if (invitationId === null) throw new NotFound("invitation");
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
