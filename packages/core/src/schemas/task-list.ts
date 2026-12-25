// Filtros y orden de la vista de lista (PRD §7.5), que la web lleva en la URL y valida con este
// mismo esquema: sin dependencias de la base, para que lo importe cualquier cliente.
import { z } from "zod";
import { columnCategory, TASK_PRIORITIES, taskPriority } from "../work/values";

/** Grupos de fecha de vencimiento, en el orden en que se muestran (DP-19). */
export const DUE_GROUPS = ["overdue", "today", "week", "later", "none"] as const;
export type DueGroup = (typeof DUE_GROUPS)[number];

/** Tareas por grupo y página en Mis tareas. */
export const GROUP_LIMIT = 200;
/** Tareas por página de la vista de papelera. */
export const TRASH_LIMIT = 50;

/** Más que esto no se pinta de una vez: la respuesta lo dice con `truncated` y, en cada columna,
 * cuántas faltan (`hidden`). */
export const LIST_LIMIT = 1000;

export const TASK_SORTS = ["position", "due", "priority", "created", "title"] as const;

export const taskListQuery = z.strictObject({
  assigneeIds: z.array(z.uuid()).max(50).optional(),
  tagIds: z.array(z.uuid()).max(50).optional(),
  priorities: z.array(taskPriority).max(TASK_PRIORITIES.length).optional(),
  categories: z.array(columnCategory).max(4).optional(),
  columnIds: z.array(z.uuid()).max(50).optional(),
  due: z.array(z.enum(DUE_GROUPS)).max(DUE_GROUPS.length).optional(),
  /** La vista de tablero no las quiere (son parte de su padre); la lista puede mostrarlas. */
  includeSubtasks: z.boolean().optional(),
  sort: z.enum(TASK_SORTS).optional(),
  direction: z.enum(["asc", "desc"]).optional(),
});
export type TaskListQuery = z.input<typeof taskListQuery>;
