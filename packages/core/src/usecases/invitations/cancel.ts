// Cancelar una invitación pendiente (PRD §6.3, FLUJO §3): owner y admin. Su enlace deja de valer.
import { and, eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { lockWorkspaceForWrite } from "../../auth/resolve";
import { invitation } from "../../db/schema/auth";
import { Forbidden, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { writeUseCase } from "../define";
import { uuidOrNull } from "../../schemas/id";

export const cancelInvitation = writeUseCase(
  "invitations.cancel",
  async ({ tx, emit }, input: { actor: Actor; workspaceId: string; invitationId: string }) => {
    const workspace = await lockWorkspaceForWrite(tx, input.workspaceId, "manage");
    await authorize(tx, input.actor, "members.manage", workspace);
    if (input.actor.via !== "session") throw new Forbidden("workspace", "members.manage");
    const invitationId = uuidOrNull(input.invitationId);
    if (invitationId === null) throw new NotFound("invitation");
    const canceled = await tx
      .update(invitation)
      .set({ status: "canceled" })
      .where(
        and(
          eq(invitation.id, invitationId),
          eq(invitation.organizationId, workspace.workspaceId),
          eq(invitation.status, "pending"),
        ),
      )
      .returning({ id: invitation.id });
    if (canceled.length === 0) throw new NotFound("invitation");
    await emit({
      type: "invitation.canceled",
      workspaceId: workspace.workspaceId,
      actor: eventActor(input.actor),
      payload: { invitationId },
    });
    return { invitationId };
  },
);
