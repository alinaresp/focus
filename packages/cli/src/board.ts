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
  const columns = list.columns.map(({ id, name, category, hidden }) => ({
    columnId: id,
    name,
    category,
    /** Tareas suyas que no caben en la lista. */
    hidden,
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

export type BoardColumn = BoardContent["columns"][number];

/** Las tareas de una columna: `3`, o `400 de 1200` si no se enseñan todas. */
export const countOf = ({ tasks, hidden }: BoardColumn) =>
  hidden === 0 ? String(tasks.length) : `${tasks.length} de ${tasks.length + hidden}`;

/** Las columnas con las tareas que caben en `room` líneas, una por tarea: por turnos, una de cada, para
 * que una larga no eche a las demás de la pantalla. Lo que no cabe cuenta como no mostrado. */
export function fitTasks(columns: readonly BoardColumn[], room: number): BoardColumn[] {
  const shown = columns.map(() => 0);
  let left = room;
  for (let turn = 0; left > 0 && columns.some(({ tasks }) => tasks.length > turn); turn += 1) {
    for (const [i, { tasks }] of columns.entries()) {
      if (left === 0) break;
      if (tasks.length <= turn) continue;
      shown[i] = turn + 1;
      left -= 1;
    }
  }
  return columns.map((column, i) => {
    const tasks = column.tasks.slice(0, shown[i]);
    return { ...column, tasks, hidden: column.hidden + column.tasks.length - tasks.length };
  });
}
