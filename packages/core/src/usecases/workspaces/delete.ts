// Borrar un workspace (PRD §6.2): solo el owner, escribiendo su clave. Se borra en cascada con sus
// eventos; después, en la misma transacción, se emite `workspace.deleted` sin workspace (TRD §5),
// con la clave y quiénes eran miembros, para que el worker cierre sus suscripciones.
import { eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { resolveWorkspace } from "../../auth/resolve";
import { member, organization } from "../../db/schema/auth";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { writeUseCase } from "../define";

export const deleteWorkspace = writeUseCase(
  "workspaces.delete",
  async ({ tx, emit }, input: { actor: Actor; workspaceId: string; confirmKey: string }) => {
    const workspace = await resolveWorkspace(tx, input.workspaceId);
    await authorize(tx, input.actor, "workspace.delete", workspace);
    // Solo una persona con sesión: ni tokens, ni automatizaciones, ni el sistema.
    if (input.actor.via !== "session") throw new Forbidden("workspace", "workspace.delete");
    // Bloquea el workspace: una transferencia o una invitación a la vez esperan a este borrado.
    const [row] = await tx
      .select({ key: organization.key })
      .from(organization)
      .where(eq(organization.id, workspace.workspaceId))
      .for("update");
    if (row === undefined) throw new NotFound("workspace");
    // Tras esperar el bloqueo, el actor puede haber dejado de ser owner (una transferencia).
    await authorize(tx, input.actor, "workspace.delete", workspace);
    if (input.confirmKey.trim().toUpperCase() !== row.key) {
      throw new Invalid("key_mismatch", ["confirmKey"]);
    }
    const members = await tx
      .select({ userId: member.userId })
      .from(member)
      .where(eq(member.organizationId, workspace.workspaceId));
    await tx.delete(organization).where(eq(organization.id, workspace.workspaceId));
    await emit({
      type: "workspace.deleted",
      workspaceId: null,
      actor: eventActor(input.actor),
      payload: {
        workspaceId: workspace.workspaceId,
        key: row.key,
        memberIds: members.map((m) => m.userId),
      },
    });
    return { workspaceId: workspace.workspaceId };
  },
);
