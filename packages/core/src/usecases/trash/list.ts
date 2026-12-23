// La vista de papelera (PRD §8.3, FLUJO §11, DP-18): lo que está en la papelera de un workspace y
// quien mira puede leer hoy, lo más reciente primero. Es el único listado que lo muestra
// (trash.hidden-everywhere). Leer depende del permiso actual, no de haber borrado la tarea
// (trash.view-lists-only-readable): a un guest, el filtro SQL de grants de D49; el proyecto, solo si
// puede leerlo. Una subtarea que se fue con su padre vuelve con él y no tiene fila propia, salvo para
// quien no puede ver ese padre. `restore` dice si se ofrece «Restaurar»; `restoreTask` lo comprueba.
import { and, desc, eq, isNotNull, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { type Actor, authorize, can } from "../../auth/can";
import { resolveWorkspace } from "../../auth/resolve";
import { organization } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { boards, projects, tasks } from "../../db/schema/work";
import { Invalid } from "../../errors";
import { TRASH_LIMIT } from "../../schemas/task-list";
import { accountCalendar } from "../../work/calendar";
import { isGuest } from "../../work/guest";
import { guestGrantReaches } from "../../work/tasks";
import { readUseCase } from "../define";

export interface TrashedTask {
  taskId: string;
  key: string;
  title: string;
  /** Su proyecto; `null` si quien mira no puede leerlo. */
  project: string | null;
  /** Instante del envío, en ISO y UTC. */
  trashedAt: string;
  /** Las subtareas que se fueron con ella y volverán con ella. */
  subtasks: number;
  /** `no`: no puede escribir en ella; las otras dos, qué lo impide aunque pueda. */
  restore: "yes" | "no" | "parent_trashed" | "project_archived";
}

export interface TrashList {
  tasks: TrashedTask[];
  /** Cursor de la página siguiente; `null`, no hay más. Apunta a la última fila devuelta: que alguna
   * de antes se restaure no hace que se salte ninguna. */
  next: string | null;
  /** Zona horaria de la cuenta, para decir cuándo se envió. */
  timeZone: string;
}

const parent = alias(tasks, "parent");

/** Instante del envío (época con microsegundos) y número de la última fila devuelta. */
const CURSOR = /^(\d{1,12}(?:\.\d{1,6})?)_(\d{1,9})$/;
const sentAt = sql<string>`extract(epoch FROM ${tasks.deletedAt})`;

export const listTrash = readUseCase(
  "trash.list",
  async (
    tx,
    input: { actor: Actor; workspaceId: string; cursor?: string | null },
  ): Promise<TrashList> => {
    const { actor } = input;
    const after = input.cursor ?? null;
    const cursor = after === null ? null : CURSOR.exec(after);
    if (after !== null && cursor === null) throw new Invalid("cursor_invalid", ["cursor"]);
    const workspace = await resolveWorkspace(tx, input.workspaceId);
    await authorize(tx, actor, "workspace.read", workspace);
    const { workspaceId } = workspace;
    const userId = actor.via === "system" ? null : actor.userId;
    const guest = await isGuest(tx, actor, workspaceId);

    const granted = (resource: SQL): SQL<boolean> =>
      guest
        ? sql<boolean>`EXISTS (SELECT 1 FROM ${grants} WHERE ${grants.userId} = ${userId}
            AND ${grants.workspaceId} = ${tasks.workspaceId} AND (${resource}))`
        : sql<boolean>`true`;
    const onProject = sql`${grants.resourceType} = 'project'
      AND ${grants.resourceId} = ${boards.projectId}`;
    const projectVisible = granted(onProject);
    const parentVisible = granted(
      sql`(${onProject}) OR (${grants.resourceType} = 'task'
        AND ${grants.resourceId} = ${tasks.parentId})`,
    );

    const rows = await tx
      .select({
        taskId: tasks.id,
        key: sql<string>`${organization.key} || '-' || ${tasks.number}`,
        number: tasks.number,
        sentAt: sql<string>`${sentAt}::text`,
        title: tasks.title,
        parentId: tasks.parentId,
        projectId: boards.projectId,
        project: projects.name,
        projectVisible,
        archived: sql<boolean>`${projects.archivedAt} IS NOT NULL`,
        parentTrashed: sql<boolean>`${parent.deletedAt} IS NOT NULL`,
        trashedAt: sql<string>`to_char(${tasks.deletedAt} AT TIME ZONE 'UTC',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
        subtasks: sql<number>`(SELECT count(*)::int FROM tasks child
          WHERE child.parent_id = ${tasks.id} AND child.deleted_at = ${tasks.deletedAt})`,
      })
      .from(tasks)
      .innerJoin(organization, eq(organization.id, tasks.workspaceId))
      .innerJoin(boards, eq(boards.id, tasks.boardId))
      .innerJoin(projects, eq(projects.id, boards.projectId))
      .leftJoin(parent, eq(parent.id, tasks.parentId))
      .where(
        and(
          eq(tasks.workspaceId, workspaceId),
          isNotNull(tasks.deletedAt),
          cursor === null
            ? undefined
            : sql`(${sentAt}, ${tasks.number}) < (${cursor[1]}::numeric, ${cursor[2]}::int)`,
          guest && userId !== null ? guestGrantReaches(userId) : undefined,
          sql`NOT (${parent.deletedAt} IS NOT DISTINCT FROM ${tasks.deletedAt}
            AND ${parentVisible})`,
        ),
      )
      .orderBy(desc(tasks.deletedAt), desc(tasks.number))
      .limit(TRASH_LIMIT + 1);
    const page = rows.slice(0, TRASH_LIMIT);

    // Al equipo, escribir le viene del rol (y de los scopes de su token), no de la tarea: una llamada
    // a `can()` decide por todas. A un guest, una por tarea, como mucho las de una página.
    const mayWrite = (row: (typeof page)[number]) =>
      can(tx, actor, "task.write", {
        kind: "task",
        workspaceId,
        projectId: row.projectId,
        taskId: row.taskId,
        parentTaskId: row.parentId,
      });
    const [first] = page;
    const last = page.at(-1);
    const team = !guest && first !== undefined && (await mayWrite(first));
    const listed: TrashedTask[] = [];
    for (const row of page) {
      const write = guest ? await mayWrite(row) : team;
      listed.push({
        taskId: row.taskId,
        key: row.key,
        title: row.title,
        project: row.projectVisible ? row.project : null,
        trashedAt: row.trashedAt,
        subtasks: row.subtasks,
        restore: !write
          ? "no"
          : row.archived
            ? "project_archived"
            : row.parentTrashed
              ? "parent_trashed"
              : "yes",
      });
    }
    return {
      tasks: listed,
      next:
        last !== undefined && rows.length > TRASH_LIMIT ? `${last.sentAt}_${last.number}` : null,
      timeZone: (await accountCalendar(tx, userId)).timeZone,
    };
  },
);
