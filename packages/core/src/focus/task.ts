// La tarea a la que se liga un foco: cualquiera que el actor pueda leer y no esté en la papelera ni en
// un proyecto archivado, que es de solo lectura (PRD §7).
import { type Actor, authorize } from "../auth/can";
import type { Tx } from "../db/client";
import { Conflict } from "../errors";
import { resolveProject } from "../work/resolve";
import { type ResolvedTask, resolveTask } from "../work/tasks";

/** Bloquea primero el workspace, luego el proyecto y luego la tarea (TRD D43), para no cruzarse con su
 * borrado ni con el archivado. El permiso y la papelera se miran con la tarea bloqueada en `share`:
 * pudo transferirse a otro proyecto o irse a la papelera entretanto. */
export async function taskToFocus(tx: Tx, actor: Actor, ref: string): Promise<ResolvedTask> {
  const found = await resolveTask(tx, ref, undefined, actor);
  await authorize(tx, actor, "task.read", found);
  const project = await resolveProject(tx, found.projectId, "share");
  const task = await resolveTask(tx, found.taskId, "share");
  await authorize(tx, actor, "task.read", task);
  if (task.trashed) throw new Conflict("task_trashed");
  // Si se transfirió entretanto, el de destino se mira sin bloquear: tomarlo tras la tarea rompería el
  // orden.
  const place =
    task.projectId === found.projectId ? project : await resolveProject(tx, task.projectId);
  if (place.archived) throw new Conflict("project_archived");
  return task;
}
