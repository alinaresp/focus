// Cambiar el rol de alguien (PRD §6.3): owner y admin, con sesión; a admin, member o guest. El
// owner no cambia por aquí (solo por transferencia, DP-11). Los grants son solo de guests (D9):
// quien deja de ser guest los pierde, para que no reaparezcan si vuelve a serlo. Y quien deja de ser
// admin pierde las invitaciones pendientes que envió.
import { and, eq } from "drizzle-orm";
import { type Actor, authorize, roleAllows } from "../../auth/can";
import { lockWorkspaceForWrite } from "../../auth/resolve";
import { member } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { Forbidden, Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { cancelPendingInvitations } from "../../invitations/cancel";
import { lockManagedMember } from "../../members/target";
import { invitationRole } from "../../schemas/invitation";
import { writeUseCase } from "../define";

export const changeMemberRole = writeUseCase(
  "members.changeRole",
  async (ctx, input: { actor: Actor; workspaceId: string; userId: string; role: string }) => {
    const { tx, emit } = ctx;
    const workspace = await lockWorkspaceForWrite(tx, input.workspaceId, "manage");
    await authorize(tx, input.actor, "members.manage", workspace);
    if (input.actor.via !== "session") throw new Forbidden("workspace", "members.manage");
    const workspaceId = workspace.workspaceId;
    const role = invitationRole.safeParse(input.role);
    if (!role.success) throw new Invalid("role_invalid", ["role"]);
    const target = await lockManagedMember(tx, workspaceId, input.userId);
    if (target.role === role.data) throw new Invalid("role_unchanged", ["role"]);
    const where = and(eq(member.organizationId, workspaceId), eq(member.userId, target.userId));
    await tx.update(member).set({ role: role.data }).where(where);
    if (target.role === "guest") {
      await tx
        .delete(grants)
        .where(and(eq(grants.workspaceId, workspaceId), eq(grants.userId, target.userId)));
    }
    // Quien deja de gestionar personas ya no invita, tampoco con lo que envió antes.
    if (roleAllows(target.role, "members.manage") && !roleAllows(role.data, "members.manage")) {
      await cancelPendingInvitations(ctx, {
        workspaceId,
        actor: eventActor(input.actor),
        sentBy: target.userId,
      });
    }
    await emit({
      type: "member.role_changed",
      workspaceId,
      actor: eventActor(input.actor),
      payload: { userId: target.userId, from: target.role, to: role.data },
    });
    return { userId: target.userId, role: role.data };
  },
);
