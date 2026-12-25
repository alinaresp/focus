// La tarea a la que se liga un foco: cualquiera que el actor pueda leer y no esté en la papelera ni en
// un proyecto archivado, que es de solo lectura (PRD §7).
import { type Actor, authorize } from "../auth/can";
import type { Tx } from "../db/client";
import { Conflict } from "../errors";
import { resolveProject } from "../work/resolve";
import { type ResolvedTask, resolveTask } from "../work/tasks";

/** Cuántas transferencias seguidas se siguen antes de pedir que se repita. */
const MAX_MOVES = 5;

/** La tarea cambió de proyecto entre mirarla y bloquearla: deshace el punto de guardado, y con él los
 * bloqueos tomados. */
class Moved extends Error {
  constructor(readonly projectId: string) {
    super("la tarea cambió de proyecto");
  }
}

/** Bloquea primero el workspace, luego el proyecto y luego la tarea (TRD D43), para no cruzarse con su
 * borrado ni con el archivado. El permiso y la papelera se miran con la tarea bloqueada en `share`:
 * pudo transferirse a otro proyecto o irse a la papelera entretanto. Si se transfirió, se suelta todo
 * y se empieza por el proyecto de destino: bloquearlo con la tarea ya tomada rompería el orden, y sin
 * bloquearlo no se vería un archivado a medio confirmar. */
export async function taskToFocus(tx: Tx, actor: Actor, ref: string): Promise<ResolvedTask> {
  const found = await resolveTask(tx, ref, undefined, actor);
  await authorize(tx, actor, "task.read", found);
  let { projectId } = found;
  for (let move = 0; move < MAX_MOVES; move++) {
    try {
      return await tx.transaction((inner) => lockedTask(inner, actor, found.taskId, projectId));
    } catch (error) {
      if (!(error instanceof Moved)) throw error;
      projectId = error.projectId;
    }
  }
  throw new Conflict("task_changed");
}

async function lockedTask(
  tx: Tx,
  actor: Actor,
  taskId: string,
  projectId: string,
): Promise<ResolvedTask> {
  const project = await resolveProject(tx, projectId, "share");
  const task = await resolveTask(tx, taskId, "share");
  // Antes de seguirla: quien ya no puede leerla no espera a nada de su proyecto nuevo.
  await authorize(tx, actor, "task.read", task);
  if (task.trashed) throw new Conflict("task_trashed");
  if (task.projectId !== project.projectId) throw new Moved(task.projectId);
  if (project.archived) throw new Conflict("project_archived");
  return task;
}
