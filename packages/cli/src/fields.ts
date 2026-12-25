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

function moment(typed: string, option: string): Moment {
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

interface Moment {
  date: string | null;
  time: string | null;
}
interface Values {
  title?: string | undefined;
  description?: string | undefined;
  priority?: Priority | undefined;
  start?: Moment | undefined;
  due?: Moment | undefined;
  estimate?: number | null | undefined;
}

/** Los campos como los pide la API; los que faltan no se tocan. */
export const apiFields = ({ title, description, priority, start, due, estimate }: Values) => ({
  ...(title === undefined ? {} : { title }),
  ...(description === undefined ? {} : { descriptionMd: description }),
  ...(priority === undefined ? {} : { priority }),
  ...(start === undefined ? {} : { startDate: start.date, startTime: start.time }),
  ...(due === undefined ? {} : { dueDate: due.date, dueTime: due.time }),
  ...(estimate === undefined ? {} : { estimateMinutes: estimate }),
});
export type Fields = ReturnType<typeof apiFields>;

/** Las opciones escritas en la terminal, como campos de la API. */
export async function fieldsFrom(io: Io, options: FieldOptions): Promise<Fields> {
  const { title, priority, start, due, estimate } = options;
  return apiFields({
    title,
    priority,
    start: start === undefined ? undefined : moment(start, "--start"),
    due: due === undefined ? undefined : moment(due, "--due"),
    description:
      options.description === "-" ? (await io.readStdin()).trimEnd() : options.description,
    estimate: estimate === undefined ? undefined : minutes(estimate),
  });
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
