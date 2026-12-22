// Qué tags ve un actor (TRD D43, D46): quien ve el workspace entero (owner, admin, member) ve todos;
// un guest solo los que lleva alguna tarea que puede leer. Un tag que no ve no existe para él, ni al
// añadirlo ni al quitarlo.
import { and, eq, isNull } from "drizzle-orm";
import { type Actor, can } from "../auth/can";
import type { Tx } from "../db/client";
import { taskTags, tasks } from "../db/schema/work";
import { resolveTask } from "./tasks";

/** Tareas con el tag que se revisan como mucho para un guest. */
const GUEST_TAG_SCAN = 200;

export async function tagVisibleTo(
  tx: Tx,
  actor: Actor,
  tag: { id: string; workspaceId: string },
): Promise<boolean> {
  if (
    await can(tx, actor, "workspace.subscribe", { kind: "workspace", workspaceId: tag.workspaceId })
  ) {
    return true;
  }
  // Una tarea en la papelera no cuenta: no aparece en ningún sitio (trash.hidden-everywhere).
  const carriers = await tx
    .select({ taskId: taskTags.taskId })
    .from(taskTags)
    .innerJoin(tasks, eq(tasks.id, taskTags.taskId))
    .where(and(eq(taskTags.tagId, tag.id), isNull(tasks.deletedAt)))
    .limit(GUEST_TAG_SCAN);
  for (const { taskId } of carriers) {
    const carrier = await resolveTask(tx, taskId);
    // Pudo irse a la papelera entre las dos lecturas.
    if (!carrier.trashed && (await can(tx, actor, "task.read", carrier))) return true;
  }
  return false;
}
