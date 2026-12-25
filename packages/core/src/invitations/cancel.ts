// Cancelar de golpe las invitaciones pendientes que dejan de valer cuando cambia una membresía
// (PRD §6.3): las dirigidas a quien se quita y las que envió quien ya no puede invitar. Si no, un
// admin quitado volvería por la que mandó a otro email suyo (adv.invite.removed-inviter-comes-back).
import { and, eq, or } from "drizzle-orm";
import { invitation } from "../db/schema/auth";
import type { EventActor } from "../events/emit";
import type { WriteContext } from "../usecases/define";

export async function cancelPendingInvitations(
  { tx, emit }: WriteContext,
  input: {
    workspaceId: string;
    actor: EventActor;
    /** Las que envió esta cuenta. */
    sentBy: string;
    /** Y, si se da, las dirigidas a este email. */
    to?: string;
  },
): Promise<void> {
  const canceled = await tx
    .update(invitation)
    .set({ status: "canceled" })
    .where(
      and(
        eq(invitation.organizationId, input.workspaceId),
        eq(invitation.status, "pending"),
        or(
          eq(invitation.inviterId, input.sentBy),
          input.to === undefined ? undefined : eq(invitation.email, input.to.toLowerCase()),
        ),
      ),
    )
    .returning({ id: invitation.id });
  for (const row of canceled) {
    await emit({
      type: "invitation.canceled",
      workspaceId: input.workspaceId,
      actor: input.actor,
      payload: { invitationId: row.id },
    });
  }
}
