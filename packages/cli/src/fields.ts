// Los campos de una tarea tal como se escriben en la terminal y como se leen en ella.
import { DUE_GROUPS, type DueGroup } from "@foco/core/task-list";
import { type Command, Option } from "commander";
import { CliError, EXIT } from "./errors";
import type { Io } from "./io";

export const PRIORITIES = {
  none: "sin prioridad",
  low: "baja",
  medium: "media",
  high: "alta",
  urgent: "urgente",
} as const;
type Priority = keyof typeof PRIORITIES;

/** Los tres plazos que se piden; `later` y `none` solo existen en la web. */
export const DUE_CHOICES = DUE_GROUPS.slice(0, 3) as ["overdue", "today", "week"];
export type DueChoice = (typeof DUE_CHOICES)[number];

export interface FieldOptions {
  title?: string;
  description?: string;
  priority?: Priority;
  start?: string;
  due?: string;
  estimate?: string;
}

/** «none» borra el valor. */
const CLEAR = "none";

export const withFields = (command: Command): Command =>
  command
    .option("--description <texto>", "descripción en Markdown; «-» la lee de la entrada")
    .addOption(new Option("--priority <prioridad>", "prioridad").choices(Object.keys(PRIORITIES)))
    .option("--start <fecha>", "inicio: 2027-01-31 o 2027-01-31T09:00; «none» lo quita")
    .option("--due <fecha>", "vencimiento, con el mismo formato")
    .option("--estimate <minutos>", "estimación en minutos; «none» la quita");

function moment(typed: string, option: string): { date: string | null; time: string | null } {
  if (typed.trim() === CLEAR) return { date: null, time: null };
  const [, date, time] = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/.exec(typed.trim()) ?? [];
  if (date === undefined) {
    throw new CliError(
      EXIT.usage,
      `${option} se escribe 2027-01-31 o 2027-01-31T09:00, o «none» para quitarla.`,
      "date_invalid",
    );
  }
  return { date, time: time ?? null };
}

function minutes(typed: string): number | null {
  if (typed.trim() === CLEAR) return null;
  if (!/^\d{1,6}$/.test(typed.trim())) {
    throw new CliError(
      EXIT.usage,
      "--estimate son minutos, en cifras, o «none» para quitarla.",
      "estimate_invalid",
    );
  }
  return Number(typed);
}

/** Las opciones escritas, como campos de la API; las que faltan no se tocan. */
export async function fieldsFrom(io: Io, options: FieldOptions) {
  const start = options.start === undefined ? undefined : moment(options.start, "--start");
  const due = options.due === undefined ? undefined : moment(options.due, "--due");
  const description =
    options.description === "-" ? (await io.readStdin()).trimEnd() : options.description;
  return {
    ...(options.title === undefined ? {} : { title: options.title }),
    ...(description === undefined ? {} : { descriptionMd: description }),
    ...(options.priority === undefined ? {} : { priority: options.priority }),
    ...(start === undefined ? {} : { startDate: start.date, startTime: start.time }),
    ...(due === undefined ? {} : { dueDate: due.date, dueTime: due.time }),
    ...(options.estimate === undefined ? {} : { estimateMinutes: minutes(options.estimate) }),
  };
}

export const priorityName = (priority: string): string =>
  PRIORITIES[priority as Priority] ?? priority;

/** «hoy 17:00», «2027-01-31», «2026-12-01 (vencida)». */
export function dueText(task: {
  dueDate: string | null;
  dueTime: string | null;
  dueGroup: DueGroup;
}): string {
  if (task.dueDate === null) return "";
  const day = task.dueGroup === "today" ? "hoy" : task.dueDate;
  const time = task.dueTime === null ? "" : ` ${task.dueTime}`;
  return `${day}${time}${task.dueGroup === "overdue" ? " (vencida)" : ""}`;
}
