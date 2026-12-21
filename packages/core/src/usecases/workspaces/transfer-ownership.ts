// Transferir la propiedad (PRD §6.3, DP-11, FLUJO §5): solo el owner, solo a un admin de ese
// workspace, escribiendo la clave. El owner pasa a admin y el admin a owner en la misma
// transacción; el índice `member_single_owner` impide dos owners y el trigger diferido, cero.
import { and, eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { resolveWorkspace } from "../../auth/resolve";
import { member, organization, user } from "../../db/schema/auth";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { writeUseCase } from "../define";

export const transferOwnership = writeUseCase(
  "workspaces.transferOwnership",
  async (
    { tx, emit },
    input: { actor: Actor; workspaceId: string; toUserId: string; confirmKey: string },
  ) => {
    const { actor } = input;
    const workspace = await resolveWorkspace(tx, input.workspaceId);
    await authorize(tx, actor, "workspace.transfer", workspace);
    // Solo una persona con sesión: ni tokens, ni automatizaciones, ni el sistema.
    if (actor.via !== "session") throw new Forbidden("workspace", "workspace.transfer");
    // Una transferencia a la vez por workspace: la segunda espera y vuelve a comprobar.
    const [row] = await tx
      .select({ key: organization.key })
      .from(organization)
      .where(eq(organization.id, workspace.workspaceId))
      .for("update");
    if (row === undefined) throw new NotFound("workspace");
    await authorize(tx, actor, "workspace.transfer", workspace);
    if (input.confirmKey.trim().toUpperCase() !== row.key) {
      throw new Invalid("key_mismatch", ["confirmKey"]);
    }
    const [target] = await tx
      .select({ role: member.role })
      .from(member)
      .where(
        and(eq(member.organizationId, workspace.workspaceId), eq(member.userId, input.toUserId)),
      );
    if (target?.role !== "admin" || input.toUserId === actor.userId) {
      throw new Invalid("target_not_admin", ["toUserId"]);
    }
    await tx
      .update(member)
      .set({ role: "admin" })
      .where(
        and(eq(member.organizationId, workspace.workspaceId), eq(member.userId, actor.userId)),
      );
    await tx
      .update(member)
      .set({ role: "owner" })
      .where(
        and(eq(member.organizationId, workspace.workspaceId), eq(member.userId, input.toUserId)),
      );
    await emit({
      type: "workspace.ownership_transferred",
      workspaceId: workspace.workspaceId,
      actor: eventActor(actor),
      payload: { fromUserId: actor.userId, toUserId: input.toUserId },
    });
    // Datos del email de cuenta al nuevo owner (PRD §6.1.6), leídos ya con el cambio hecho.
    const [mail] = await tx
      .select({
        to: user.email,
        name: user.name,
        workspaceName: organization.name,
        workspaceSlug: organization.slug,
      })
      .from(user)
      .innerJoin(organization, eq(organization.id, workspace.workspaceId))
      .where(eq(user.id, input.toUserId));
    const [previous] = await tx
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, actor.userId));
    return {
      ownerId: input.toUserId,
      email: { ...mail!, previousOwnerName: previous?.name ?? "" },
    };
  },
);
