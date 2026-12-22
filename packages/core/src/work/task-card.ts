// La tarea tal como la muestran tablero, lista y Mis tareas: sus campos, su clave pública y lo que
// añade `cardExtras`. Una sola forma para los tres listados.
import { sql } from "drizzle-orm";
import { organization } from "../db/schema/auth";
import { tasks } from "../db/schema/work";
import type { CardExtras } from "./cards";
import type { DueGroup } from "../schemas/task-list";

/** `HH:MM`, como se guarda: Postgres devuelve un `time` con segundos. */
const hourAndMinute = (column: typeof tasks.startTime | typeof tasks.dueTime) =>
  sql<string | null>`left(${column}::text, 5)`;

/** Columnas comunes de la tarea para un `select`. */
export const cardFields = {
  id: tasks.id,
  key: sql<string>`${organization.key} || '-' || ${tasks.number}`,
  number: tasks.number,
  title: tasks.title,
  columnId: tasks.columnId,
  parentId: tasks.parentId,
  position: tasks.position,
  priority: tasks.priority,
  startDate: tasks.startDate,
  startTime: hourAndMinute(tasks.startTime),
  dueDate: tasks.dueDate,
  dueTime: hourAndMinute(tasks.dueTime),
  estimateMinutes: tasks.estimateMinutes,
};

export interface TaskCard extends CardExtras {
  id: string;
  key: string;
  number: number;
  title: string;
  columnId: string | null;
  parentId: string | null;
  position: string;
  priority: string;
  startDate: string | null;
  startTime: string | null;
  dueDate: string | null;
  dueTime: string | null;
  estimateMinutes: number | null;
  dueGroup: DueGroup;
}
