// Las sesiones de foco completadas de una cuenta en un rango de días (TRD §11): la base de las
// estadísticas y del CSV. Solo las del actor, en todos sus workspaces; los días son los de la zona
// horaria de su cuenta y una sesión cuenta en el día en que empezó.
import { and, eq, gte, isNotNull, isNull, lt, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { type Actor, authorize } from "../auth/can";
import { resolveWorkspace } from "../auth/resolve";
import type { Tx } from "../db/client";
import { inUuids } from "../db/in-uuids";
import { pomodoroSessions } from "../db/schema/focus";
import { tasks } from "../db/schema/work";
import { Invalid } from "../errors";
import { readableBy } from "../realtime/readable";
import { accountCalendar } from "../work/calendar";
import { resolveTask } from "../work/tasks";
import { focusAccount } from "./session";

/** Un año bisiesto entero. */
export const MAX_RANGE_DAYS = 366;
const DEFAULT_RANGE_DAYS = 7;

export interface HistoryInput {
  actor: Actor;
  /** Primer y último día, incluidos (`2027-01-31`). */
  from?: string;
  to?: string;
  /** Cuántos días, si falta alguna de las dos fechas: con ninguna, los últimos hasta hoy. */
  days?: number;
  workspaceId?: string;
  /** UUID o clave. */
  taskId?: string;
}

export interface History {
  userId: string;
  timeZone: string;
  from: Temporal.PlainDate;
  to: Temporal.PlainDate;
  /** El instante en que empieza cada día del rango y, al final, el que sigue al último. */
  starts: string[];
  where: SQL;
}

const day = z.iso.date();

function parseDay(value: string | undefined, field: string): Temporal.PlainDate | null {
  if (value === undefined) return null;
  if (!day.safeParse(value).success) throw new Invalid("date_invalid", [field]);
  const date = Temporal.PlainDate.from(value);
  // Lejos de estos años no hay sesiones, y Postgres no admite el año 0.
  if (date.year < 2000 || date.year > 2100) throw new Invalid("date_invalid", [field]);
  return date;
}

/** Valida el rango y los filtros. Un workspace o una tarea que el actor no puede leer no existen. */
export async function focusHistory(tx: Tx, input: HistoryInput): Promise<History> {
  const { actor } = input;
  const userId = await focusAccount(tx, actor);
  const { timeZone, today } = await accountCalendar(tx, userId);
  const asked = { from: parseDay(input.from, "from"), to: parseDay(input.to, "to") };
  const { days: length = DEFAULT_RANGE_DAYS } = input;
  if (!Number.isInteger(length) || length < 1) throw new Invalid("range_invalid", ["days"]);
  if (length > MAX_RANGE_DAYS) throw new Invalid("range_too_long", ["days"]);
  const span = { days: length - 1 };
  const to = asked.to ?? asked.from?.add(span) ?? today;
  const from = asked.from ?? to.subtract(span);
  const days = from.until(to).days + 1;
  if (days < 1) throw new Invalid("range_invalid", ["from", "to"]);
  if (days > MAX_RANGE_DAYS) throw new Invalid("range_too_long", ["from", "to"]);

  const conditions = [
    eq(pomodoroSessions.userId, userId),
    eq(pomodoroSessions.kind, "focus"),
    eq(pomodoroSessions.status, "completed"),
  ];
  if (input.workspaceId !== undefined) {
    const workspace = await resolveWorkspace(tx, input.workspaceId);
    await authorize(tx, actor, "workspace.read", workspace);
    conditions.push(eq(pomodoroSessions.workspaceId, workspace.workspaceId));
  }
  if (input.taskId !== undefined) {
    const task = await resolveTask(tx, input.taskId, undefined, actor);
    await authorize(tx, actor, "task.read", task);
    conditions.push(eq(pomodoroSessions.taskId, task.taskId));
  }
  // El comienzo de cada día en su zona: con un cambio de hora, un día dura 23 o 25.
  const starts = Array.from({ length: days + 1 }, (_, i) =>
    from.add({ days: i }).toZonedDateTime(timeZone).toInstant().toString(),
  );
  conditions.push(
    gte(pomodoroSessions.startedAt, starts[0]!),
    lt(pomodoroSessions.startedAt, starts[days]!),
  );
  return { userId, timeZone, from, to, starts, where: and(...conditions)! };
}

/** Milisegundos reales de una sesión cerrada (la misma cuenta que `elapsed.ts`): una pausa sin
 * reanudar llega hasta el fin. Con los nombres escritos: Drizzle quita la tabla a las columnas de una
 * consulta de una sola tabla, y dentro de la subconsulta `id` sería el de la pausa. */
export const closedMs = sql<number>`greatest(0, round(1000 * extract(epoch FROM
  pomodoro_sessions.ended_at - pomodoro_sessions.started_at - coalesce((
    SELECT sum(coalesce(p.resumed_at, pomodoro_sessions.ended_at) - p.paused_at)
    FROM pomodoro_pauses p WHERE p.session_id = pomodoro_sessions.id
  ), interval '0'))))`.mapWith(Number);

/** Tiempo dedicado a una tarea: los focos completados de todas las cuentas (CONTEXT). */
export async function dedicatedMs(tx: Tx, taskId: string): Promise<number> {
  const [row] = await tx
    .select({ ms: sql<number>`coalesce(sum(${closedMs}), 0)`.mapWith(Number) })
    .from(pomodoroSessions)
    .where(
      and(
        eq(pomodoroSessions.taskId, taskId),
        eq(pomodoroSessions.status, "completed"),
        isNotNull(pomodoroSessions.endedAt),
      ),
    );
  return row?.ms ?? 0;
}

/** De cuáles de esas tareas se dicen la clave y el título: las que el actor puede leer hoy y no están en
 * la papelera, que no salen en ningún listado (PRD §8.3). Un token sin `read`, ninguna. */
export async function namedTasks(
  tx: Tx,
  actor: Actor,
  userId: string,
  taskIds: readonly string[],
): Promise<Set<string>> {
  if (actor.via === "token" && !actor.scopes.includes("read")) return new Set();
  const readable = await readableBy(tx, userId, taskIds);
  if (readable.size === 0) return readable;
  const rows = await tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(inUuids(tasks.id, readable), isNull(tasks.deletedAt)));
  return new Set(rows.map((row) => row.id));
}
