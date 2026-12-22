// Valores cerrados del trabajo (TRD §5): categorías de columna y prioridades de tarea. Fuente única
// para el esquema, los casos de uso y la interfaz.
import { z } from "zod";

export const COLUMN_CATEGORIES = ["not_started", "active", "done", "closed"] as const;
export const columnCategory = z.enum(COLUMN_CATEGORIES);
export type ColumnCategory = z.infer<typeof columnCategory>;

export const TASK_PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;
export const taskPriority = z.enum(TASK_PRIORITIES);
export type TaskPriority = z.infer<typeof taskPriority>;
