// Resolución de tareas desde la base (TRD §6): su workspace, proyecto, tablero y padre salen de sus
// filas, nunca del cliente. Un id ajeno, inexistente o mal formado es `NotFound`.
import { eq } from "drizzle-orm";
import { type Actor, authorize, type ResolvedResource } from "../auth/can";
import type { Tx } from "../db/client";
import { boards, tasks } from "../db/schema/work";
import { Conflict, NotFound } from "../errors";
import { uuidOrNull } from "../schemas/id";
import { requireReadCommitted, resolveProject } from "./resolve";

export type ResolvedTask = Extract<ResolvedResource, { kind: "task" }> & {
  boardId: string;
  columnId: string | null;
  trashed: boolean;
  title: string;
};

export async function resolveTask(
  tx: Tx,
  taskId: string,
  lock?: "key share" | "no key update",
): Promise<ResolvedTask> {
  const id = uuidOrNull(taskId);
  if (id === null) throw new NotFound("task");
  const query = tx
    .select({
      id: tasks.id,
      workspaceId: tasks.workspaceId,
      projectId: boards.projectId,
      boardId: tasks.boardId,
      columnId: tasks.columnId,
      parentId: tasks.parentId,
      deletedAt: tasks.deletedAt,
      title: tasks.title,
    })
    .from(tasks)
    .innerJoin(boards, eq(boards.id, tasks.boardId))
    .where(eq(tasks.id, id));
  const [row] = lock === undefined ? await query : await query.for(lock, { of: tasks });
  if (row === undefined) throw new NotFound("task");
  return {
    kind: "task",
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    taskId: row.id,
    parentTaskId: row.parentId,
    boardId: row.boardId,
    columnId: row.columnId,
    trashed: row.deletedAt !== null,
    title: row.title,
  };
}

/**
 * Una tarea que el actor puede cambiar (`task.write`), fuera de la papelera y de un proyecto
 * archivado, bloqueada `FOR NO KEY UPDATE` tras su workspace y su proyecto: los cambios sobre una
 * misma tarea van de uno en uno, y una transferencia (que cambia su tablero) espera.
 */
export async function writableTask(tx: Tx, actor: Actor, taskId: string): Promise<ResolvedTask> {
  const found = await resolveTask(tx, taskId);
  const project = await resolveProject(tx, found.projectId, "share");
  await authorize(tx, actor, "task.write", found);
  if (project.archived) throw new Conflict("project_archived");
  const task = await resolveTask(tx, found.taskId, "no key update");
  // Pasó a otro proyecto entre la resolución y el bloqueo: se reintenta desde fuera.
  if (task.projectId !== found.projectId) throw new Conflict("task_changed");
  if (task.trashed) throw new Conflict("task_trashed");
  // El bloqueo de la tarea solo ordena; para contar y posicionar hay que ver lo confirmado.
  await requireReadCommitted(tx);
  return task;
}

/** `HH:MM:SS` de Postgres a `HH:MM`, el formato de entrada y de los eventos. */
export function shortTime(value: string | null): string | null {
  return value === null ? null : value.slice(0, 5);
}
