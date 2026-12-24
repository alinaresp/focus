// A qué tableros puede transferir una tarea quien mira (FLUJO §10), con sus columnas y la que le
// tocaría: la primera de la categoría de la actual, o ninguna si hay que elegirla. Son los destinos
// que `transferTask` aceptaría, que los vuelve a comprobar: los proyectos sin archivar del workspace
// donde puede escribir (a un guest, solo el de la tarea) sin su propio tablero. Una subtarea va con
// su padre y no tiene destinos. Exige `task.write`: a quien solo lee no se le ofrece transferir.
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { type Actor, authorize, can } from "../../auth/can";
import { boards, columns, projects } from "../../db/schema/work";
import { Conflict } from "../../errors";
import { isGuest } from "../../work/guest";
import { resolveProject } from "../../work/resolve";
import { resolveTask } from "../../work/tasks";
import { readUseCase } from "../define";
import type { TaskColumn } from "./get";

export interface TaskDestination {
  boardId: string;
  slug: string;
  name: string;
  columns: TaskColumn[];
  /** La columna de la misma categoría; `null`, hay que elegirla. */
  columnId: string | null;
}

export interface TaskDestinations {
  projects: { projectId: string; name: string; current: boolean; boards: TaskDestination[] }[];
}

export const taskDestinations = readUseCase(
  "tasks.destinations",
  async (tx, input: { actor: Actor; taskId: string }): Promise<TaskDestinations> => {
    const { actor } = input;
    const task = await resolveTask(tx, input.taskId, undefined, actor);
    await authorize(tx, actor, "task.write", task);
    if (task.trashed) throw new Conflict("task_trashed");
    if ((await resolveProject(tx, task.projectId)).archived) throw new Conflict("project_archived");
    if (task.parentTaskId !== null) return { projects: [] };

    const guest = await isGuest(tx, actor, task.workspaceId);
    const candidates = await tx
      .select({ projectId: projects.id, name: projects.name })
      .from(projects)
      .where(
        and(
          eq(projects.workspaceId, task.workspaceId),
          isNull(projects.archivedAt),
          guest ? eq(projects.id, task.projectId) : undefined,
        ),
      )
      .orderBy(sql`lower(${projects.name})`, asc(projects.id));
    // A un guest le queda como mucho un proyecto; al equipo, escribir le viene del rol (y de los
    // scopes de su token), no del proyecto: una llamada a `can()` decide por todos.
    const [first] = candidates;
    if (
      first === undefined ||
      !(await can(tx, actor, "project.write", {
        kind: "project",
        workspaceId: task.workspaceId,
        projectId: first.projectId,
      }))
    ) {
      return { projects: [] };
    }

    const found = await tx
      .select({
        boardId: boards.id,
        projectId: boards.projectId,
        slug: boards.slug,
        name: boards.name,
      })
      .from(boards)
      .where(
        and(
          inArray(
            boards.projectId,
            candidates.map((project) => project.projectId),
          ),
          ne(boards.id, task.boardId),
        ),
      )
      .orderBy(asc(boards.position), asc(boards.id));
    const allColumns = await tx
      .select({
        boardId: columns.boardId,
        columnId: columns.id,
        name: columns.name,
        category: columns.category,
      })
      .from(columns)
      .where(inArray(columns.boardId, [task.boardId, ...found.map((board) => board.boardId)]))
      .orderBy(asc(columns.position), asc(columns.id));
    const category = allColumns.find((column) => column.columnId === task.columnId)?.category;

    return {
      projects: candidates.flatMap(({ projectId, name }) => {
        const own = found
          .filter((board) => board.projectId === projectId)
          .map((board) => {
            const list = allColumns
              .filter((column) => column.boardId === board.boardId)
              .map(({ boardId: _, ...column }) => column);
            return {
              boardId: board.boardId,
              slug: board.slug,
              name: board.name,
              columns: list,
              columnId: list.find((column) => column.category === category)?.columnId ?? null,
            };
          });
        return own.length === 0
          ? []
          : [{ projectId, name, current: projectId === task.projectId, boards: own }];
      }),
    };
  },
);
