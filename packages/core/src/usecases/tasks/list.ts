// Tareas de un tablero para la vista de tablero y la de lista (PRD §7.5, FLUJO §7), con filtros y
// orden que la web lleva en la URL. Exige leer el proyecto: un guest con grant de tarea no ve el
// tablero (escalation.guest-task-grant-cannot-list-board). Nunca devuelve tareas en la papelera
// (trash.hidden-everywhere). "Hoy" y "esta semana" del filtro por fecha son los de la cuenta.
// Varios valores de un filtro se suman (cualquiera vale); filtros distintos se exigen todos.
import { and, asc, desc, eq, exists, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { type Actor, authorize, can } from "../../auth/can";
import { organization } from "../../db/schema/auth";
import { boards, columns, projects, taskAssignees, tasks, taskTags } from "../../db/schema/work";
import { Invalid, NotFound } from "../../errors";
import { accountCalendar, dueGroup, dueSql } from "../../work/calendar";
import { cardExtras } from "../../work/cards";
import { peopleOf, type TaskPerson } from "../../work/people";
import { resolveBoard, resolveProject } from "../../work/resolve";
import { cardFields, type TaskCard } from "../../work/task-card";
import { LIST_LIMIT, type TaskListQuery, taskListQuery } from "../../schemas/task-list";
import { readUseCase } from "../define";

export interface TaskList {
  board: {
    boardId: string;
    projectId: string;
    archived: boolean;
    name: string;
    projectName: string;
  };
  /** Qué puede hacer quien mira, según `can()`: crear y editar tareas, y gestionar columnas. */
  allowed: { write: boolean; manageColumns: boolean };
  /** Los asignados de las tareas devueltas. */
  people: TaskPerson[];
  columns: {
    id: string;
    name: string;
    category: string;
    position: string;
    /** Tareas suyas que cumplen los filtros y no caben en `tasks`. */
    hidden: number;
  }[];
  tasks: TaskCard[];
  /** Falta alguna: la suma de `hidden` no es cero. */
  truncated: boolean;
  today: string;
}

export const listTasks = readUseCase(
  "tasks.list",
  async (
    tx,
    input: { actor: Actor; boardId: string; query?: TaskListQuery; now?: Temporal.Instant },
  ): Promise<TaskList> => {
    const parsed = taskListQuery.safeParse(input.query ?? {});
    if (!parsed.success) {
      throw new Invalid(
        "list_query_invalid",
        parsed.error.issues.map((i) => String(i.path[0])),
      );
    }
    const query = parsed.data;
    const board = await resolveBoard(tx, input.boardId);
    const project = await resolveProject(tx, board.projectId);
    await authorize(tx, input.actor, "project.read", project);
    const calendar = await accountCalendar(
      tx,
      input.actor.via === "system" ? null : input.actor.userId,
      input.now,
    );

    const [names] = await tx
      .select({ name: boards.name, projectName: projects.name })
      .from(boards)
      .innerJoin(projects, eq(projects.id, boards.projectId))
      .where(eq(boards.id, board.boardId));
    if (names === undefined) throw new NotFound("board");
    const boardColumns = await tx
      .select({
        id: columns.id,
        name: columns.name,
        category: columns.category,
        position: columns.position,
      })
      .from(columns)
      .where(eq(columns.boardId, board.boardId))
      .orderBy(asc(columns.position), asc(columns.id));

    const filters: (SQL | undefined)[] = [
      eq(tasks.boardId, board.boardId),
      isNull(tasks.deletedAt),
    ];
    if (query.includeSubtasks !== true) filters.push(isNull(tasks.parentId));
    if (query.assigneeIds !== undefined && query.assigneeIds.length > 0) {
      filters.push(
        exists(
          tx
            .select({ one: sql`1` })
            .from(taskAssignees)
            .where(
              and(
                eq(taskAssignees.taskId, tasks.id),
                inArray(taskAssignees.userId, query.assigneeIds),
              ),
            ),
        ),
      );
    }
    if (query.tagIds !== undefined && query.tagIds.length > 0) {
      filters.push(
        exists(
          tx
            .select({ one: sql`1` })
            .from(taskTags)
            .where(and(eq(taskTags.taskId, tasks.id), inArray(taskTags.tagId, query.tagIds))),
        ),
      );
    }
    if (query.priorities !== undefined && query.priorities.length > 0) {
      filters.push(inArray(tasks.priority, query.priorities));
    }
    if (query.categories !== undefined && query.categories.length > 0) {
      filters.push(inArray(columns.category, query.categories));
    }
    if (query.columnIds !== undefined && query.columnIds.length > 0) {
      filters.push(inArray(tasks.columnId, query.columnIds));
    }
    if (query.due !== undefined && query.due.length > 0) {
      filters.push(or(...query.due.map((group) => dueSql(group, calendar))));
    }

    const dir = query.direction === "desc" ? desc : asc;
    const parent = sql`(SELECT p.position FROM tasks p WHERE p.id = ${tasks.parentId})`;
    // Una subtarea va con su padre aunque esté en otra columna.
    const parentColumn = sql`(SELECT pc.position FROM tasks p JOIN columns pc ON pc.id = p.column_id
      WHERE p.id = ${tasks.parentId})`;
    const order: SQL[] = (() => {
      switch (query.sort ?? "position") {
        case "position":
          // Columna, y dentro, cada subtarea justo tras su padre.
          return [
            dir(sql`coalesce(${parentColumn}, ${columns.position})`),
            dir(sql`coalesce(${parent}, ${tasks.position})`),
            sql`${tasks.parentId} NULLS FIRST`,
            dir(tasks.position),
          ];
        case "due":
          return [
            query.direction === "desc"
              ? sql`${tasks.dueDate} DESC NULLS LAST`
              : sql`${tasks.dueDate} ASC NULLS LAST`,
            query.direction === "desc"
              ? sql`${tasks.dueTime} DESC NULLS LAST`
              : sql`${tasks.dueTime} ASC NULLS LAST`,
          ];
        case "priority":
          return [
            dir(
              sql`array_position(ARRAY['none','low','medium','high','urgent'], ${tasks.priority})`,
            ),
          ];
        case "created":
          return [dir(tasks.createdAt)];
        case "title":
          return [dir(sql`lower(${tasks.title})`), dir(tasks.title)];
      }
    })();

    const matching = (only?: SQL) =>
      tx
        .select(cardFields)
        .from(tasks)
        .innerJoin(organization, eq(organization.id, tasks.workspaceId))
        .innerJoin(columns, eq(columns.id, tasks.columnId))
        .where(and(...filters, only))
        .orderBy(...order, asc(tasks.number));
    let page = await matching().limit(LIST_LIMIT + 1);
    const truncated = page.length > LIST_LIMIT;
    const hidden = new Map<string, number>();
    if (truncated) {
      page = page.slice(0, LIST_LIMIT);
      // En el orden del tablero, las primeras serían las de las primeras columnas y las demás
      // saldrían vacías sin estarlo. Entran por turnos, una de cada columna: la que tiene pocas sale
      // entera y las largas se reparten el resto.
      if ((query.sort ?? "position") === "position") {
        const turns = tx
          .select({
            id: tasks.id,
            turn: sql<number>`row_number() OVER (PARTITION BY ${tasks.columnId}
              ORDER BY ${sql.join([...order, asc(tasks.number)], sql`, `)})`.as("turn"),
          })
          .from(tasks)
          .innerJoin(columns, eq(columns.id, tasks.columnId))
          .where(and(...filters))
          .as("turns");
        const chosen = tx
          .select({ id: turns.id })
          .from(turns)
          .orderBy(asc(turns.turn), asc(turns.id))
          .limit(LIST_LIMIT);
        page = await matching(inArray(tasks.id, chosen));
      }
      const totals = await tx
        .select({ columnId: columns.id, total: sql<number>`count(*)::int` })
        .from(tasks)
        .innerJoin(columns, eq(columns.id, tasks.columnId))
        .where(and(...filters))
        .groupBy(columns.id);
      for (const { columnId, total } of totals) {
        hidden.set(columnId, total - page.filter((row) => row.columnId === columnId).length);
      }
    }
    const extras = await cardExtras(
      tx,
      page.map((row) => row.id),
    );
    const people = await peopleOf(
      tx,
      [...extras.values()].flatMap((extra) => extra.assigneeIds),
    );
    const writable = !project.archived && (await can(tx, input.actor, "project.write", project));
    return {
      allowed: {
        write: writable,
        manageColumns:
          !project.archived && (await can(tx, input.actor, "structure.manage", project)),
      },
      people,
      board: {
        boardId: board.boardId,
        projectId: board.projectId,
        archived: project.archived,
        ...names,
      },
      columns: boardColumns.map((column) => ({ ...column, hidden: hidden.get(column.id) ?? 0 })),
      tasks: page.map((row) => ({
        ...row,
        ...extras.get(row.id)!,
        dueGroup: dueGroup(row.dueDate, calendar),
      })),
      truncated,
      today: calendar.today.toString(),
    };
  },
);
