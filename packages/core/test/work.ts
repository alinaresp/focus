// Estructura y tareas para los tests, insertadas directamente (sin casos de uso): proyectos,
// carpetas, tableros con una columna de cada categoría y tareas con su número correlativo.
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import type { GrantResourceType } from "../src/auth/roles";
import type { Db } from "../src/db/client";
import { organization } from "../src/db/schema/auth";
import { boards, columns, folders, projects, tasks } from "../src/db/schema/work";
import type { ColumnCategory } from "../src/work/values";

/** Slug único a partir de un id (los tests no eligen nombres de URL). */
const slugOf = (prefix: string, id: string) => `${prefix}-${id.replaceAll("-", "").slice(-12)}`;

export async function addProject(
  db: Db,
  input: { workspaceId: string; id?: string; name?: string; slug?: string },
): Promise<string> {
  const [row] = await db
    .insert(projects)
    .values({
      ...(input.id === undefined ? {} : { id: input.id }),
      workspaceId: input.workspaceId,
      name: input.name ?? "Proyecto",
      slug: input.slug ?? slugOf("p", input.id ?? crypto.randomUUID()),
    })
    .returning({ id: projects.id });
  return row!.id;
}

export async function addFolder(
  db: Db,
  input: { projectId: string; name?: string; position?: string },
): Promise<string> {
  const [row] = await db
    .insert(folders)
    .values({
      projectId: input.projectId,
      name: input.name ?? "Carpeta",
      position: input.position ?? "a0",
    })
    .returning({ id: folders.id });
  return row!.id;
}

export type BoardColumns = Record<ColumnCategory, string>;

/** Un tablero con una columna por categoría, en el orden del flujo. */
export async function addBoard(
  db: Db,
  input: {
    workspaceId: string;
    projectId: string;
    folderId?: string;
    name?: string;
    slug?: string;
    position?: string;
  },
): Promise<{ boardId: string; columns: BoardColumns }> {
  const [board] = await db
    .insert(boards)
    .values({
      workspaceId: input.workspaceId,
      projectId: input.projectId,
      folderId: input.folderId ?? null,
      name: input.name ?? "Tablero",
      slug: input.slug ?? slugOf("b", crypto.randomUUID()),
      position: input.position ?? "a0",
    })
    .returning({ id: boards.id });
  const boardId = board!.id;
  const specs: [ColumnCategory, string, string][] = [
    ["not_started", "Por hacer", "a0"],
    ["active", "En curso", "a1"],
    ["done", "Hecho", "a2"],
    ["closed", "Cerrada", "a3"],
  ];
  const rows = await db
    .insert(columns)
    .values(specs.map(([category, name, position]) => ({ boardId, name, category, position })))
    .returning({ id: columns.id, category: columns.category });
  const byCategory = Object.fromEntries(rows.map((row) => [row.category, row.id])) as BoardColumns;
  return { boardId, columns: byCategory };
}

/** Una tarea con el siguiente número de su workspace, como hará el caso de uso (F1-T04). */
export async function addTask(
  db: Db,
  input: {
    workspaceId: string;
    boardId: string;
    columnId: string;
    id?: string;
    parentId?: string;
    title?: string;
    position?: string;
    priority?: string;
    startDate?: string;
    dueDate?: string;
    dueTime?: string;
  },
): Promise<{ id: string; number: number }> {
  return db.transaction(async (tx) => {
    const [counter] = await tx
      .update(organization)
      .set({ nextTaskNumber: sql`${organization.nextTaskNumber} + 1` })
      .where(eq(organization.id, input.workspaceId))
      .returning({ next: organization.nextTaskNumber });
    const number = counter!.next - 1;
    // Al final de su columna (o de las subtareas de su padre).
    const [last] = await tx
      .select({ position: tasks.position })
      .from(tasks)
      .where(
        input.parentId === undefined
          ? and(eq(tasks.columnId, input.columnId), isNull(tasks.parentId))
          : eq(tasks.parentId, input.parentId),
      )
      .orderBy(desc(tasks.position))
      .limit(1);
    const [row] = await tx
      .insert(tasks)
      .values({
        ...(input.id === undefined ? {} : { id: input.id }),
        workspaceId: input.workspaceId,
        number,
        boardId: input.boardId,
        columnId: input.columnId,
        parentId: input.parentId ?? null,
        title: input.title ?? `Tarea ${number}`,
        position: input.position ?? generateKeyBetween(last?.position ?? null, null),
        ...(input.priority === undefined ? {} : { priority: input.priority }),
        ...(input.startDate === undefined ? {} : { startDate: input.startDate }),
        ...(input.dueDate === undefined ? {} : { dueDate: input.dueDate }),
        ...(input.dueTime === undefined ? {} : { dueTime: input.dueTime }),
      })
      .returning({ id: tasks.id });
    return { id: row!.id, number };
  });
}

/**
 * Recursos a los que apunta un grant, con el id que el test necesita: un proyecto, o una tarea en
 * un proyecto y un tablero propios. Ya existen en la base, así que aparecen en `grant_targets`.
 */
export async function addGrantableResources(
  db: Db,
  rows: readonly { resourceType: GrantResourceType; resourceId: string; workspaceId: string }[],
): Promise<void> {
  for (const row of rows) {
    if (row.resourceType === "project") {
      await addProject(db, { workspaceId: row.workspaceId, id: row.resourceId });
      continue;
    }
    const projectId = await addProject(db, { workspaceId: row.workspaceId });
    const board = await addBoard(db, { workspaceId: row.workspaceId, projectId });
    await addTask(db, {
      workspaceId: row.workspaceId,
      boardId: board.boardId,
      columnId: board.columns.not_started,
      id: row.resourceId,
    });
  }
}
