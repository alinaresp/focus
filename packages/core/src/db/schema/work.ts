// Trabajo (TRD §5): proyectos, carpetas, tableros, columnas, tareas y lo que cuelga de ellas.
// La jerarquía se comprueba en la base, no solo en los casos de uso: una carpeta, una columna o un
// padre de otro sitio no se pueden referenciar (claves foráneas compuestas y triggers de la
// migración 0010). `search_vector` llega con la búsqueda (F3) e `is_template` con las plantillas
// (F4).
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { COLUMN_CATEGORIES, TASK_PRIORITIES } from "../../work/values";
import { organization, user } from "./auth";

const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

const id = () =>
  uuid("id")
    .default(sql`uuidv7()`)
    .primaryKey();
const createdAt = () =>
  timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull();
/** Clave de `fractional-indexing`: se compara byte a byte (collation C), nunca según el idioma. */
const position = () => text("position").notNull();
const SLUG = "^[a-z0-9]+(-[a-z0-9]+)*$";

export const projects = pgTable(
  "projects",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    color: text("color"),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "string" }),
    createdAt: createdAt(),
  },
  (table) => [
    unique("projects_workspace_slug_unique").on(table.workspaceId, table.slug),
    // Destino de las claves compuestas: un tablero o una tarea dicen también su workspace.
    unique("projects_id_workspace_unique").on(table.id, table.workspaceId),
    check("projects_slug_format", sql`${table.slug} ~ ${sql.raw(`'${SLUG}'`)}`),
  ],
);

export const folders = pgTable(
  "folders",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: position(),
    createdAt: createdAt(),
  },
  (table) => [
    unique("folders_id_project_unique").on(table.id, table.projectId),
    // Borrar un proyecto (o su workspace) busca sus carpetas por proyecto.
    index("folders_project_idx").on(table.projectId),
  ],
);

export const boards = pgTable(
  "boards",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    folderId: uuid("folder_id"),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    position: position(),
    createdAt: createdAt(),
  },
  (table) => [
    // El proyecto es del mismo workspace que dice el tablero, y la carpeta, del mismo proyecto.
    foreignKey({
      name: "boards_project_workspace_fk",
      columns: [table.projectId, table.workspaceId],
      foreignColumns: [projects.id, projects.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      name: "boards_folder_project_fk",
      columns: [table.folderId, table.projectId],
      foreignColumns: [folders.id, folders.projectId],
    }),
    unique("boards_project_slug_unique").on(table.projectId, table.slug),
    unique("boards_id_workspace_unique").on(table.id, table.workspaceId),
    index("boards_folder_idx").on(table.folderId),
    check("boards_slug_format", sql`${table.slug} ~ ${sql.raw(`'${SLUG}'`)}`),
  ],
);

export const columns = pgTable(
  "columns",
  {
    id: id(),
    boardId: uuid("board_id")
      .notNull()
      .references(() => boards.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    category: text("category").notNull(),
    color: text("color"),
    position: position(),
    createdAt: createdAt(),
  },
  (table) => [
    unique("columns_id_board_unique").on(table.id, table.boardId),
    index("columns_board_idx").on(table.boardId),
    check("columns_category_valid", sql`${table.category} IN (${inList(COLUMN_CATEGORIES)})`),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    boardId: uuid("board_id").notNull(),
    // Nula solo en la papelera: borrar la columna de una tarea enviada a la papelera la deja sin
    // columna, y al restaurarla va a la primera del tablero (PRD §8.3).
    columnId: uuid("column_id"),
    parentId: uuid("parent_id"),
    title: text("title").notNull(),
    descriptionMd: text("description_md").default("").notNull(),
    priority: text("priority").default("none").notNull(),
    startDate: date("start_date", { mode: "string" }),
    startTime: time("start_time"),
    dueDate: date("due_date", { mode: "string" }),
    dueTime: time("due_time"),
    estimateMinutes: integer("estimate_minutes"),
    position: position(),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "string" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "string" }),
    createdAt: createdAt(),
  },
  (table) => [
    unique("tasks_workspace_number_unique").on(table.workspaceId, table.number),
    // El tablero es del workspace de la tarea y la columna, de su tablero.
    foreignKey({
      name: "tasks_board_workspace_fk",
      columns: [table.boardId, table.workspaceId],
      foreignColumns: [boards.id, boards.workspaceId],
    }),
    // La columna, de su tablero: `tasks_column_board_fk` (column_id, board_id), con
    // `ON DELETE SET NULL (column_id)`, que drizzle no declara, va en la migración 0010.
    check(
      "tasks_column_unless_trashed",
      sql`${table.columnId} IS NOT NULL OR ${table.deletedAt} IS NOT NULL`,
    ),
    // El padre, del mismo tablero: `tasks_parent_same_board_fk` (parent_id, board_id), diferida
    // para que una transferencia mueva padre y subtareas en cualquier orden, se declara en la
    // migración 0010 (drizzle no declara claves diferidas). El nivel único, en su trigger.
    unique("tasks_id_workspace_unique").on(table.id, table.workspaceId),
    unique("tasks_id_board_unique").on(table.id, table.boardId),
    index("tasks_board_column_idx").on(table.boardId, table.columnId),
    index("tasks_parent_idx").on(table.parentId),
    // Las vecinas de un hueco al crear, mover o transferir (D47): por columna y en orden.
    index("tasks_column_position_idx")
      .on(table.columnId, table.position)
      .where(sql`${table.parentId} IS NULL`),
    check("tasks_number_positive", sql`${table.number} >= 1`),
    check("tasks_priority_valid", sql`${table.priority} IN (${inList(TASK_PRIORITIES)})`),
    check("tasks_not_own_parent", sql`${table.parentId} <> ${table.id}`),
    // Una hora sin su día no significa nada (D25).
    check(
      "tasks_start_time_needs_date",
      sql`${table.startTime} IS NULL OR ${table.startDate} IS NOT NULL`,
    ),
    check(
      "tasks_due_time_needs_date",
      sql`${table.dueTime} IS NULL OR ${table.dueDate} IS NOT NULL`,
    ),
    check(
      "tasks_estimate_non_negative",
      sql`${table.estimateMinutes} IS NULL OR ${table.estimateMinutes} >= 0`,
    ),
  ],
);

export const taskAssignees = pgTable(
  "task_assignees",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.taskId, table.userId] }),
    index("task_assignees_user_idx").on(table.userId),
  ],
);

export const tags = pgTable(
  "tags",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color"),
    createdAt: createdAt(),
  },
  (table) => [
    // «Urgente» y «urgente» son el mismo tag.
    uniqueIndex("tags_workspace_name_unique").on(table.workspaceId, sql`lower(${table.name})`),
    unique("tags_id_workspace_unique").on(table.id, table.workspaceId),
  ],
);

export const taskTags = pgTable(
  "task_tags",
  {
    taskId: uuid("task_id").notNull(),
    tagId: uuid("tag_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.taskId, table.tagId] }),
    // Tarea y tag del mismo workspace.
    foreignKey({
      name: "task_tags_task_fk",
      columns: [table.taskId, table.workspaceId],
      foreignColumns: [tasks.id, tasks.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      name: "task_tags_tag_fk",
      columns: [table.tagId, table.workspaceId],
      foreignColumns: [tags.id, tags.workspaceId],
    }).onDelete("cascade"),
    index("task_tags_tag_idx").on(table.tagId),
  ],
);

export const checklists = pgTable(
  "checklists",
  {
    id: id(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    position: position(),
    createdAt: createdAt(),
  },
  (table) => [index("checklists_task_idx").on(table.taskId)],
);

export const checklistItems = pgTable(
  "checklist_items",
  {
    id: id(),
    checklistId: uuid("checklist_id")
      .notNull()
      .references(() => checklists.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    done: boolean("done").default(false).notNull(),
    position: position(),
    createdAt: createdAt(),
  },
  (table) => [index("checklist_items_checklist_idx").on(table.checklistId)],
);
