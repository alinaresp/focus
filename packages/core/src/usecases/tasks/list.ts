// Tareas de un tablero para la vista de tablero y la de lista (PRD §7.5, FLUJO §7), con filtros y
// orden que la web lleva en la URL. Exige leer el proyecto: un guest con grant de tarea no ve el
// tablero (escalation.guest-task-grant-cannot-list-board). Nunca devuelve tareas en la papelera
// (trash.hidden-everywhere). "Hoy" y "esta semana" del filtro por fecha son los de la cuenta.
// Varios valores de un filtro se suman (cualquiera vale); filtros distintos se exigen todos.
import { and, asc, desc, eq, exists, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { type Actor, authorize, can } from "../../auth/can";
import { organization, user } from "../../db/schema/auth";
import { columns, taskAssignees, tasks, taskTags } from "../../db/schema/work";
import { Invalid } from "../../errors";
import { accountCalendar, dueGroup, dueSql } from "../../work/calendar";
import { cardExtras } from "../../work/cards";
import { resolveBoard, resolveProject } from "../../work/resolve";
import { cardFields, type TaskCard } from "../../work/task-card";
import { LIST_LIMIT, type TaskListQuery, taskListQuery } from "../../schemas/task-list";
import { readUseCase } from "../define";

/** Lo público de un asignado: lo que ve cualquiera que puede leer la tarea (`resource.people`). */
export interface ListPerson {
  userId: string;
  name: string;
  handle: string;
  image: string | null;
}

export interface TaskList {
  board: { boardId: string; projectId: string; archived: boolean };
  /** Qué puede hacer quien mira, según `can()`: crear y editar tareas, y gestionar columnas. */
  allowed: { write: boolean; manageColumns: boolean };
  /** Los asignados de las tareas devueltas. */
  people: ListPerson[];
  columns: { id: string; name: string; category: string; position: string }[];
  tasks: TaskCard[];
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

    const rows = await tx
      .select(cardFields)
      .from(tasks)
      .innerJoin(organization, eq(organization.id, tasks.workspaceId))
      .innerJoin(columns, eq(columns.id, tasks.columnId))
      .where(and(...filters))
      .orderBy(...order, asc(tasks.number))
      .limit(LIST_LIMIT + 1);
    const truncated = rows.length > LIST_LIMIT;
    const page = rows.slice(0, LIST_LIMIT);
    const extras = await cardExtras(
      tx,
      page.map((row) => row.id),
    );
    const assigned = [...new Set([...extras.values()].flatMap((extra) => extra.assigneeIds))];
    const people =
      assigned.length === 0
        ? []
        : await tx
            .select({ userId: user.id, name: user.name, handle: user.handle, image: user.image })
            .from(user)
            .where(inArray(user.id, assigned))
            .orderBy(asc(user.handle));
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
      },
      columns: boardColumns,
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
