// La tarea a la que se liga un foco: cualquiera que el actor pueda leer y no esté en la papelera.
import { type Actor, authorize } from "../auth/can";
import { lockWorkspaceForWrite } from "../auth/resolve";
import type { Tx } from "../db/client";
import { Conflict } from "../errors";
import { type ResolvedTask, resolveTask } from "../work/tasks";

/** Bloquea primero el workspace y luego la tarea (TRD D43), para no cruzarse con su borrado. El
 * permiso y la papelera se miran con la tarea bloqueada en `share`: pudo transferirse a otro proyecto
 * o irse a la papelera entretanto. */
export async function taskToFocus(tx: Tx, actor: Actor, ref: string): Promise<ResolvedTask> {
  const found = await resolveTask(tx, ref, undefined, actor);
  await authorize(tx, actor, "task.read", found);
  await lockWorkspaceForWrite(tx, found.workspaceId, "accept");
  const task = await resolveTask(tx, found.taskId, "share");
  await authorize(tx, actor, "task.read", task);
  if (task.trashed) throw new Conflict("task_trashed");
  return task;
}
