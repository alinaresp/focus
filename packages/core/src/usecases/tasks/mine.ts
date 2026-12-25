// Mis tareas (PRD §7.6, FLUJO §6, DP-19): lo asignado a quien mira en un workspace, también
// subtareas (con el título del padre), sin proyectos archivados, sin papelera y sin lo terminado
// (columnas de categoría hecha o cerrada). Se agrupa en Vencidas, Hoy, Esta semana (hasta el
// domingo), Más adelante y Sin fecha, con la zona horaria de la cuenta y en el servidor
// (dates.today-uses-account-timezone). Cada grupo trae hasta `GROUP_LIMIT` y dice si hay más; se
// pide el resto de un grupo con `group` y `offset`, así ningún grupo tapa a otro.
// Un guest solo ve lo que hoy puede leer, y del padre de una subtarea solo lo que puede leer: los
// dos con el filtro SQL de grants de D49, en la misma consulta.
import { and, asc, eq, isNull, notInArray, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { type Actor, authorize } from "../../auth/can";
import { resolveWorkspace } from "../../auth/resolve";
import { member, organization } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { boards, columns, projects, taskAssignees, tasks } from "../../db/schema/work";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { DUE_GROUPS, type DueGroup, GROUP_LIMIT } from "../../schemas/task-list";
import { accountCalendar, dueSql } from "../../work/calendar";
import { cardExtras } from "../../work/cards";
import { peopleOf, type TaskPerson } from "../../work/people";
import { cardFields, type TaskCard } from "../../work/task-card";
import { guestGrantReaches } from "../../work/tasks";
import { readUseCase } from "../define";

export interface MyTask extends TaskCard {
  parentTitle: string | null;
  /** Solo si quien mira puede leer el proyecto: un grant de tarea no muestra sus contenedores. */
  boardId: string | null;
  projectId: string | null;
  /** La columna se ve con la tarea, también con un grant solo de ella. */
  columnName: string;
}

export interface MyTasks {
  timeZone: string;
  today: string;
  weekEnd: string;
  groups: Record<DueGroup, MyTask[]>;
  /** Los asignados de las tareas devueltas: los ve quien puede leer la tarea. */
  people: TaskPerson[];
  /** Si el grupo sigue tras lo devuelto: se pide con `group` y `offset`. */
  more: Record<DueGroup, boolean>;
}

const parent = alias(tasks, "parent");

export const myTasks = readUseCase(
  "tasks.mine",
  async (
    tx,
    input: {
      actor: Actor;
      workspaceId: string;
      /** Solo este grupo, desde `offset` (para «ver más»). */
      group?: DueGroup;
      offset?: number;
      now?: Temporal.Instant;
    },
  ): Promise<MyTasks> => {
    const { actor } = input;
    if (actor.via === "system") throw new Forbidden("account", "task.read");
    const offset = input.offset ?? 0;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) {
      throw new Invalid("offset_invalid", ["offset"]);
    }
    if (input.group !== undefined && !DUE_GROUPS.includes(input.group)) {
      throw new Invalid("group_invalid", ["group"]);
    }
    const workspace = await resolveWorkspace(tx, input.workspaceId);
    await authorize(tx, actor, "workspace.read", workspace);
    const calendar = await accountCalendar(tx, actor.userId, input.now);
    // La membresía se lee una vez y decide todo lo demás: sin ella (se fue entre medias), no existe.
    const [membership] = await tx
      .select({ role: member.role })
      .from(member)
      .where(
        and(eq(member.organizationId, workspace.workspaceId), eq(member.userId, actor.userId)),
      );
    if (membership === undefined) throw new NotFound("workspace");
    const guest = membership.role === "guest";
    // Del padre, a un guest solo si un grant suyo lo alcanza (proyecto o el propio padre).
    const parentVisible: SQL<boolean> = guest
      ? sql<boolean>`EXISTS (SELECT 1 FROM ${grants} WHERE ${grants.userId} = ${actor.userId}
          AND ${grants.workspaceId} = ${tasks.workspaceId}
          AND ((${grants.resourceType} = 'project' AND ${grants.resourceId} = ${boards.projectId})
            OR (${grants.resourceType} = 'task' AND ${grants.resourceId} = ${tasks.parentId})))`
      : sql<boolean>`true`;
    const projectVisible: SQL<boolean> = guest
      ? sql<boolean>`EXISTS (SELECT 1 FROM ${grants} WHERE ${grants.userId} = ${actor.userId}
          AND ${grants.workspaceId} = ${tasks.workspaceId}
          AND ${grants.resourceType} = 'project' AND ${grants.resourceId} = ${boards.projectId})`
      : sql<boolean>`true`;

    const pageOf = (group: DueGroup, from: number) =>
      tx
        .select({
          ...cardFields,
          parentTitle: parent.title,
          parentVisible,
          projectVisible,
          boardId: tasks.boardId,
          projectId: boards.projectId,
          columnName: columns.name,
        })
        .from(taskAssignees)
        .innerJoin(tasks, eq(tasks.id, taskAssignees.taskId))
        .innerJoin(organization, eq(organization.id, tasks.workspaceId))
        .innerJoin(boards, eq(boards.id, tasks.boardId))
        .innerJoin(projects, eq(projects.id, boards.projectId))
        .innerJoin(columns, eq(columns.id, tasks.columnId))
        .leftJoin(parent, eq(parent.id, tasks.parentId))
        .where(
          and(
            eq(taskAssignees.userId, actor.userId),
            eq(tasks.workspaceId, workspace.workspaceId),
            isNull(tasks.deletedAt),
            // Una subtarea de un padre en la papelera tampoco: está allí con él.
            isNull(parent.deletedAt),
            isNull(projects.archivedAt),
            notInArray(columns.category, ["done", "closed"]),
            // A un guest, solo lo que hoy puede leer, antes del límite: lo oculto no ocupa sitio.
            guest ? guestGrantReaches(actor.userId) : undefined,
            dueSql(group, calendar),
          ),
        )
        .orderBy(
          sql`${tasks.dueDate} ASC NULLS LAST`,
          sql`${tasks.dueTime} ASC NULLS LAST`,
          sql`array_position(ARRAY['urgent','high','medium','low','none'], ${tasks.priority})`,
          asc(tasks.number),
        )
        .limit(GROUP_LIMIT + 1)
        .offset(from);

    const groups = Object.fromEntries(DUE_GROUPS.map((g) => [g, [] as MyTask[]])) as Record<
      DueGroup,
      MyTask[]
    >;
    const more = Object.fromEntries(DUE_GROUPS.map((g) => [g, false])) as Record<DueGroup, boolean>;
    const wanted = input.group === undefined ? DUE_GROUPS : [input.group];
    const pages = new Map<DueGroup, Awaited<ReturnType<typeof pageOf>>>();
    for (const group of wanted) {
      const rows = await pageOf(group, input.group === undefined ? 0 : offset);
      more[group] = rows.length > GROUP_LIMIT;
      pages.set(group, rows.slice(0, GROUP_LIMIT));
    }
    const extras = await cardExtras(
      tx,
      [...pages.values()].flat().map((row) => row.id),
    );
    for (const [group, rows] of pages) {
      groups[group] = rows.map(({ parentVisible: visible, projectVisible: seen, ...row }) => ({
        ...row,
        ...(visible ? {} : { parentId: null, parentTitle: null }),
        ...(seen ? {} : { boardId: null, projectId: null }),
        ...extras.get(row.id)!,
        dueGroup: group,
      }));
    }
    return {
      timeZone: calendar.timeZone,
      today: calendar.today.toString(),
      weekEnd: calendar.weekEnd.toString(),
      groups,
      people: await peopleOf(
        tx,
        [...extras.values()].flatMap((extra) => extra.assigneeIds),
      ),
      more,
    };
  },
);
