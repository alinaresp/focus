// Quitar a alguien del workspace (PRD §6.3): owner y admin, con sesión. Borra sus grants en ese
// workspace y cancela las invitaciones pendientes a su email y las que envió, en la misma
// transacción: si vuelve por otra invitación, no recupera los antiguos. Al owner no se le quita (DP-11).
import { and, eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { lockWorkspaceForWrite } from "../../auth/resolve";
import { member, user } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { Forbidden, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { cancelPendingInvitations } from "../../invitations/cancel";
import { lockInvitee } from "../../invitations/lock";
import { lockManagedMember } from "../../members/target";
import { uuidOrNull } from "../../schemas/id";
import { writeUseCase } from "../define";

export const removeMember = writeUseCase(
  "members.remove",
  async (ctx, input: { actor: Actor; workspaceId: string; userId: string }) => {
    const { tx, emit } = ctx;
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
    // Las invitaciones pendientes a su email y las que envió dejan de valer: quitarle no se deshace
    // aceptando un enlace anterior, ni con otra cuenta suya.
    await cancelPendingInvitations(ctx, {
      workspaceId,
      actor: eventActor(input.actor),
      sentBy: target.userId,
      to: account.email,
    });
    await emit({
      type: "member.removed",
      workspaceId,
      actor: eventActor(input.actor),
      payload: { userId: target.userId, role: target.role },
    });
    return { userId: target.userId };
  },
);
