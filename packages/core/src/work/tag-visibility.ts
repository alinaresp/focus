// Qué tags ve un actor (TRD D43, D46): quien ve el workspace entero (owner, admin, member) ve todos;
// un guest solo los que lleva alguna tarea que puede leer. Un tag que no ve no existe para él, ni al
// añadirlo ni al quitarlo.
import { eq } from "drizzle-orm";
import { type Actor, can } from "../auth/can";
import type { Tx } from "../db/client";
import { taskTags } from "../db/schema/work";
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
  const carriers = await tx
    .select({ taskId: taskTags.taskId })
    .from(taskTags)
    .where(eq(taskTags.tagId, tag.id))
    .limit(GUEST_TAG_SCAN);
  for (const { taskId } of carriers) {
    if (await can(tx, actor, "task.read", await resolveTask(tx, taskId))) return true;
  }
  return false;
}
