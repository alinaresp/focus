// Estadísticas de foco de la cuenta en todos sus workspaces (PRD §10): tiempo por día y por tarea.
// Los minutos cuentan siempre; las tareas que el actor ya no puede leer y las que están en la papelera se
// juntan en una sola fila sin clave ni título (adv.pomodoro.stats-hide-lost-access). Nunca acepta otra cuenta.
import { eq, sql } from "drizzle-orm";
import { inUuids } from "../../db/in-uuids";
import { organization } from "../../db/schema/auth";
import { pomodoroSessions } from "../../db/schema/focus";
import { tasks } from "../../db/schema/work";
import { closedMs, focusHistory, type HistoryInput, namedTasks } from "../../focus/history";
import type { FocusTask } from "../../focus/state";
import { readUseCase } from "../define";

export interface FocusTotal {
  ms: number;
  sessions: number;
}

export interface FocusStats extends FocusTotal {
  from: string;
  to: string;
  timeZone: string;
  /** Todos los días del rango, también los que no tienen sesiones. */
  days: (FocusTotal & { date: string })[];
  /** De más a menos tiempo; `task` es `null` en las sesiones sin tarea. */
  tasks: (FocusTotal & { task: FocusTask | null })[];
}

export const focusStats = readUseCase(
  "focus.stats",
  async (tx, input: HistoryInput): Promise<FocusStats> => {
    const history = await focusHistory(tx, input);
    const { from, to, starts, userId } = history;
    const bounds = sql`${`{${starts.join(",")}}`}::timestamptz[]`;
    const day = sql<number>`width_bucket(${pomodoroSessions.startedAt}, ${bounds})`.mapWith(Number);
    const rows = await tx
      .select({
        // Por posición: Postgres no reconoce como iguales dos expresiones con parámetros distintos.
        day,
        taskId: pomodoroSessions.taskId,
        ms: sql<number>`sum(${closedMs})`.mapWith(Number),
        sessions: sql<number>`count(*)`.mapWith(Number),
      })
      .from(pomodoroSessions)
      .where(history.where)
      .groupBy(sql`1`, sql`2`);

    const days = starts.slice(0, -1).map((_, i) => ({
      date: from.add({ days: i }).toString(),
      ms: 0,
      sessions: 0,
    }));
    const byTask = new Map<string | null, FocusTotal>();
    const ids = [...new Set(rows.flatMap((row) => (row.taskId === null ? [] : [row.taskId])))];
    const readable = await namedTasks(tx, input.actor, userId, ids);
    const total = { ms: 0, sessions: 0 };
    for (const row of rows) {
      const key = row.taskId === null || readable.has(row.taskId) ? row.taskId : "hidden";
      const task = byTask.get(key) ?? { ms: 0, sessions: 0 };
      byTask.set(key, task);
      for (const sum of [total, days[row.day - 1]!, task]) {
        sum.ms += row.ms;
        sum.sessions += row.sessions;
      }
    }
    const named = new Map(
      readable.size === 0
        ? []
        : (
            await tx
              .select({
                taskId: tasks.id,
                key: sql<string>`${organization.key} || '-' || ${tasks.number}`,
                title: tasks.title,
              })
              .from(tasks)
              .innerJoin(organization, eq(organization.id, tasks.workspaceId))
              .where(inUuids(tasks.id, readable))
          ).map((task) => [task.taskId, task]),
    );
    const taskOf = (id: string | null): FocusTask | null => {
      if (id === null) return null;
      const task = named.get(id);
      return task === undefined ? { visible: false } : { visible: true, ...task };
    };
    return {
      from: from.toString(),
      to: to.toString(),
      timeZone: history.timeZone,
      ...total,
      days,
      tasks: [...byTask]
        .map(([id, sum]) => ({ task: taskOf(id), ...sum }))
        .toSorted((a, b) => b.ms - a.ms),
    };
  },
);
