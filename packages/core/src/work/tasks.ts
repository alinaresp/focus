// Resolución de tareas desde la base (TRD §6): su workspace, proyecto, tablero y padre salen de sus
// filas, nunca del cliente. Un id ajeno, inexistente o mal formado es `NotFound`.
import { eq } from "drizzle-orm";
import type { ResolvedResource } from "../auth/can";
import type { Tx } from "../db/client";
import { boards, tasks } from "../db/schema/work";
import { NotFound } from "../errors";
import { uuidOrNull } from "../schemas/id";

export type ResolvedTask = Extract<ResolvedResource, { kind: "task" }> & {
  boardId: string;
  columnId: string | null;
  trashed: boolean;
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
  };
}

/** `HH:MM:SS` de Postgres a `HH:MM`, el formato de entrada y de los eventos. */
export function shortTime(value: string | null): string | null {
  return value === null ? null : value.slice(0, 5);
}
