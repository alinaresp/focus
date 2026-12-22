// "Hoy" y "esta semana" de una cuenta (PRD §7.6, FLUJO §6): se calculan en el servidor con la zona
// horaria de la cuenta y la semana de lunes a domingo, para que web, CLI y MCP coincidan
// (dates.today-uses-account-timezone). Las fechas de las tareas son días sin hora de zona
// (`due_date`); se agrupan por día, aunque tengan hora.
import { and, eq, gt, isNull, lt, type SQL, sql } from "drizzle-orm";
import type { Tx } from "../db/client";
import { user } from "../db/schema/auth";
import { tasks } from "../db/schema/work";
import type { DueGroup } from "../schemas/task-list";

export interface AccountCalendar {
  timeZone: string;
  today: Temporal.PlainDate;
  /** El domingo de esta semana (lunes a domingo). */
  weekEnd: Temporal.PlainDate;
}

/** Una zona que Temporal no conoce (dato antiguo o manipulado) cuenta como UTC. */
function zoneOrUtc(zone: string): string {
  try {
    Temporal.Now.instant().toZonedDateTimeISO(zone);
    return zone;
  } catch {
    return "UTC";
  }
}

export function calendarAt(timeZone: string, now: Temporal.Instant): AccountCalendar {
  const zone = zoneOrUtc(timeZone);
  const today = now.toZonedDateTimeISO(zone).toPlainDate();
  return { timeZone: zone, today, weekEnd: today.add({ days: 7 - today.dayOfWeek }) };
}

/** El calendario de la cuenta en `now` (por defecto, ahora); sin cuenta (sistema), en UTC. */
export async function accountCalendar(
  tx: Tx,
  userId: string | null,
  now: Temporal.Instant = Temporal.Now.instant(),
): Promise<AccountCalendar> {
  if (userId === null) return calendarAt("UTC", now);
  const [row] = await tx.select({ timeZone: user.timezone }).from(user).where(eq(user.id, userId));
  return calendarAt(row?.timeZone ?? "UTC", now);
}

export function dueGroup(due: string | null, calendar: AccountCalendar): DueGroup {
  if (due === null) return "none";
  const date = Temporal.PlainDate.from(due);
  const vsToday = Temporal.PlainDate.compare(date, calendar.today);
  if (vsToday < 0) return "overdue";
  if (vsToday === 0) return "today";
  return Temporal.PlainDate.compare(date, calendar.weekEnd) <= 0 ? "week" : "later";
}

/** El mismo grupo como condición SQL sobre `tasks.due_date`. */
export function dueSql(group: DueGroup, calendar: AccountCalendar): SQL {
  const today = calendar.today.toString();
  const weekEnd = calendar.weekEnd.toString();
  switch (group) {
    case "none":
      return isNull(tasks.dueDate);
    case "overdue":
      return lt(tasks.dueDate, today);
    case "today":
      return eq(tasks.dueDate, today);
    case "week":
      return and(gt(tasks.dueDate, today), sql`${tasks.dueDate} <= ${weekEnd}`)!;
    case "later":
      return gt(tasks.dueDate, weekEnd);
  }
}
