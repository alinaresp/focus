// Un tablero por columnas, como lo enseñan `board show` y `board watch`.
import type { Board } from "./refs";
import type { Session } from "./session";

export const TRUNCATED = "Aviso: hay más tareas de las que se muestran.\n";

export async function boardContent(session: Session, found: Board, signal?: AbortSignal) {
  const list = await session.read(
    (api) => api.tasks.list.query({ boardId: found.boardId }, signal ? { signal } : {}),
    "No existe el tablero o ya no tienes acceso.",
  );
  const handles = new Map(list.people.map(({ userId, handle }) => [userId, handle]));
  const columns = list.columns.map(({ id, name, category }) => ({
    columnId: id,
    name,
    category,
    tasks: list.tasks
      .filter((task) => task.columnId === id)
      .map((task) => ({
        taskId: task.id,
        key: task.key,
        title: task.title,
        priority: task.priority,
        dueDate: task.dueDate,
        dueTime: task.dueTime,
        dueGroup: task.dueGroup,
        assignees: task.assigneeIds.flatMap((id) => handles.get(id) ?? []),
      })),
  }));
  return {
    boardId: found.boardId,
    name: found.name,
    project: found.project.name,
    columns,
    truncated: list.truncated,
  };
}
export type BoardContent = Awaited<ReturnType<typeof boardContent>>;
