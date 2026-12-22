// Esquemas de entrada de las tareas (PRD §7.2): los usan los casos de uso, el router, el CLI y el
// MCP (ESTANDARES §4). Las longitudes se cuentan en grafemas, lo que una persona ve como un carácter
// (adv.unicode.titles), y ningún grafema puede pasar de 32 unidades UTF-16: el emoji más largo
// (pareja con tonos de piel) ocupa 15, y así un grafema con cientos de marcas combinantes («zalgo»)
// no se cuela como un carácter.
import { z } from "zod";
import { taskPriority } from "../work/values";
import { hasControlOrDirection } from "./text";

export const TASK_TITLE_MAX = 200;
export const TASK_DESCRIPTION_MAX = 20_000;
export const TASK_ESTIMATE_MAX_MINUTES = 60_000;
export const GRAPHEME_MAX_UNITS = 32;

const graphemes = new Intl.Segmenter("es", { granularity: "grapheme" });

/** ¿Cabe en `max` grafemas, ninguno de más de 32 unidades? */
export function fitsGraphemes(value: string, max: number): boolean {
  let count = 0;
  for (const { segment } of graphemes.segment(value)) {
    count += 1;
    if (count > max || segment.length > GRAPHEME_MAX_UNITS) return false;
  }
  return true;
}

/** Una línea de 1 a `max` grafemas. Los saltos de línea y tabuladores de un texto pegado se
 * vuelven espacios; el texto de derecha a izquierda es válido (se aísla al mostrarlo); el resto de
 * controles y las marcas de dirección explícitas, que falsean lo que se ve, no. */
export const lineText = (max: number) =>
  z
    .string()
    // Tope previo, antes de recorrer la cadena: nada más largo puede caber tras normalizar.
    .max(max * GRAPHEME_MAX_UNITS * 2)
    .transform((value) => value.replace(/\s+/g, " ").trim())
    // Algo visible: un texto de solo espacios de ancho cero no se distingue de uno vacío.
    .refine((value) => /[^\s\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(value), {
      message: "vacío",
    })
    .refine((value) => value.isWellFormed(), { message: "texto mal formado" })
    .refine((value) => !hasControlOrDirection(value), { message: "sin caracteres de control" })
    .refine((value) => fitsGraphemes(value, max), { message: `hasta ${max} caracteres` });

/** Título de tarea o de checklist: de 1 a 200 grafemas. */
export const taskTitle = lineText(TASK_TITLE_MAX);

export const CHECKLIST_ITEM_MAX = 500;
/** Ítem de checklist: de 1 a 500 grafemas. */
export const checklistItemText = lineText(CHECKLIST_ITEM_MAX);

/** Descripción en Markdown: varias líneas, hasta 20 000 grafemas; sin controles salvo saltos y
 * tabuladores. */
export const taskDescription = z
  .string()
  .max(TASK_DESCRIPTION_MAX * GRAPHEME_MAX_UNITS)
  .transform((value) => value.replace(/\r\n?/g, "\n"))
  .refine((value) => value.isWellFormed(), { message: "texto mal formado" })
  .refine((value) => !/[\p{Cc}]/u.test(value.replace(/[\n\t]/g, "")), {
    message: "sin caracteres de control",
  })
  .refine((value) => fitsGraphemes(value, TASK_DESCRIPTION_MAX), {
    message: `hasta ${TASK_DESCRIPTION_MAX} caracteres`,
  });

/** Día del calendario `AAAA-MM-DD` (D25: sin zona). */
export const calendarDate = z
  .string()
  // Desde el año 1: Postgres no admite el año 0 que Temporal sí acepta.
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !value.startsWith("0000"), { message: "fecha inexistente" })
  .refine(
    (value) => {
      try {
        Temporal.PlainDate.from(value, { overflow: "reject" });
        return true;
      } catch {
        return false;
      }
    },
    { message: "fecha inexistente" },
  );

/** Hora del día `HH:MM` (D25: sin zona, en la de la cuenta de quien la mira). */
export const timeOfDay = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "hora no válida" });

export const estimateMinutes = z.number().int().min(0).max(TASK_ESTIMATE_MAX_MINUTES);

/** Campos editables de una tarea; `null` borra el valor. */
export const taskFields = z.strictObject({
  title: taskTitle.optional(),
  descriptionMd: taskDescription.optional(),
  priority: taskPriority.optional(),
  startDate: calendarDate.nullable().optional(),
  startTime: timeOfDay.nullable().optional(),
  dueDate: calendarDate.nullable().optional(),
  dueTime: timeOfDay.nullable().optional(),
  estimateMinutes: estimateMinutes.nullable().optional(),
});
export type TaskFields = z.input<typeof taskFields>;

export interface TaskSchedule {
  startDate: string | null;
  startTime: string | null;
  dueDate: string | null;
  dueTime: string | null;
}

/** Fechas coherentes: una hora necesita su día y el inicio no va después del vencimiento. */
export function scheduleProblem(schedule: TaskSchedule): string | null {
  if (schedule.startTime !== null && schedule.startDate === null) return "start_time_needs_date";
  if (schedule.dueTime !== null && schedule.dueDate === null) return "due_time_needs_date";
  if (schedule.startDate !== null && schedule.dueDate !== null) {
    const start = `${schedule.startDate}T${schedule.startTime ?? "00:00"}`;
    const due = `${schedule.dueDate}T${schedule.dueTime ?? "23:59"}`;
    if (start > due) return "start_after_due";
  }
  return null;
}
