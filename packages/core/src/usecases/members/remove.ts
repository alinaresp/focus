// Quitar a alguien del workspace (PRD §6.3): owner y admin, con sesión. Borra sus grants en ese
// workspace y cancela sus invitaciones pendientes en la misma transacción: si vuelve por otra
// invitación, no recupera los antiguos. Al owner no se le quita (DP-11).
import { and, eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { lockWorkspaceForWrite } from "../../auth/resolve";
import { invitation, member, user } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { Forbidden, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { lockInvitee } from "../../invitations/lock";
import { lockManagedMember } from "../../members/target";
import { uuidOrNull } from "../../schemas/id";
import { writeUseCase } from "../define";

export const removeMember = writeUseCase(
  "members.remove",
  async ({ tx, emit }, input: { actor: Actor; workspaceId: string; userId: string }) => {
    const workspace = await lockWorkspaceForWrite(tx, input.workspaceId, "manage");
    await authorize(tx, input.actor, "members.manage", workspace);
    if (input.actor.via !== "session") throw new Forbidden("workspace", "members.manage");
    const workspaceId = workspace.workspaceId;
    const userId = uuidOrNull(input.userId);
    if (userId === null) throw new NotFound("member");
    const [account] = await tx.select({ email: user.email }).from(user).where(eq(user.id, userId));
    if (account === undefined) throw new NotFound("member");
    // Mismo candado que invitar y aceptar: ninguna aceptación de esta persona queda a medias.
    await lockInvitee(tx, workspaceId, account.email);
    const target = await lockManagedMember(tx, workspaceId, userId);
    await tx
      .delete(grants)
      .where(and(eq(grants.workspaceId, workspaceId), eq(grants.userId, target.userId)));
    await tx
      .delete(member)
      .where(and(eq(member.organizationId, workspaceId), eq(member.userId, target.userId)));
    // Sus invitaciones pendientes a este workspace dejan de valer: quitarle no se deshace
    // aceptando un enlace anterior.
    const canceled = await tx
      .update(invitation)
      .set({ status: "canceled" })
      .where(
        and(
          eq(invitation.organizationId, workspaceId),
          eq(invitation.email, account.email.toLowerCase()),
          eq(invitation.status, "pending"),
        ),
      )
      .returning({ id: invitation.id });
    for (const row of canceled) {
      await emit({
        type: "invitation.canceled",
        workspaceId,
        actor: eventActor(input.actor),
        payload: { invitationId: row.id },
      });
    }
    await emit({
      type: "member.removed",
      workspaceId,
      actor: eventActor(input.actor),
      payload: { userId: target.userId, role: target.role },
    });
    return { userId: target.userId };
  },
);
