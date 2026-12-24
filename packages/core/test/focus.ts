// Ayudas de los tests de foco: en vez de esperar, la sesión activa se mueve hacia atrás en el tiempo.
import { eq, sql } from "drizzle-orm";
import type { Db } from "../src/db/client";
import { pomodoroPauses, pomodoroSessions } from "../src/db/schema/focus";
import { tasks } from "../src/db/schema/work";
import { elapsedMs } from "../src/focus/elapsed";
import { activeSession } from "../src/focus/session";

/** Como si hubieran pasado `minutes` minutos desde la última marca de la sesión activa. */
export async function passMinutes(db: Db, userId: string, minutes: number): Promise<void> {
  await db.transaction(async (tx) => {
    const session = await activeSession(tx, { userId });
    if (session === null) throw new Error("no hay sesión activa");
    const back = Temporal.Duration.from({ seconds: Math.round(minutes * 60) });
    const earlier = (mark: string) => Temporal.Instant.from(mark).subtract(back).toString();
    await tx
      .update(pomodoroSessions)
      .set({ startedAt: earlier(session.startedAt) })
      .where(eq(pomodoroSessions.id, session.id));
    // Una a una chocarían con la restricción de solapes: se quitan y se vuelven a poner.
    await tx.delete(pomodoroPauses).where(eq(pomodoroPauses.sessionId, session.id));
    for (const pause of session.pauses) {
      await tx.insert(pomodoroPauses).values({
        sessionId: session.id,
        pausedAt: earlier(pause.pausedAt),
        resumedAt: pause.resumedAt === null ? null : earlier(pause.resumedAt),
      });
    }
  });
}

/** Las sesiones de la cuenta, de la primera a la última, con sus minutos reales (redondeados). */
export async function sessionsOf(db: Db, userId: string) {
  const rows = await db
    .select()
    .from(pomodoroSessions)
    .where(eq(pomodoroSessions.userId, userId))
    .orderBy(pomodoroSessions.startedAt, pomodoroSessions.id);
  const result = [];
  for (const row of rows) {
    const pauses = await db
      .select()
      .from(pomodoroPauses)
      .where(eq(pomodoroPauses.sessionId, row.id))
      .orderBy(pomodoroPauses.pausedAt);
    const minutes = Math.round(elapsedMs({ ...row, pauses }, Temporal.Now.instant()) / 60_000);
    result.push({ ...row, pauses, minutes });
  }
  return result;
}

/** Deja la cuenta sin sesiones. */
export async function clearFocus(db: Db, userId: string): Promise<void> {
  await db.execute(sql`DELETE FROM pomodoro_sessions WHERE user_id = ${userId}`);
}

/** Una sesión ya cerrada, de `minutes` minutos desde `at` (con sus pausas dentro). */
export async function addSession(
  db: Db,
  userId: string,
  options: {
    at: string;
    minutes: number;
    kind?: "focus" | "break";
    status?: "completed" | "abandoned";
    taskId?: string;
    pauses?: [string, string | null][];
  },
): Promise<void> {
  const { at, minutes, kind = "focus", status = "completed", taskId, pauses = [] } = options;
  const start = Temporal.Instant.from(at);
  const [task] =
    taskId === undefined
      ? []
      : await db.select({ workspaceId: tasks.workspaceId }).from(tasks).where(eq(tasks.id, taskId));
  const [row] = await db
    .insert(pomodoroSessions)
    .values({
      userId,
      kind,
      status,
      plannedMinutes: Math.max(1, Math.ceil(minutes)),
      startedAt: start.toString(),
      endedAt: start.add({ seconds: Math.round(minutes * 60) }).toString(),
      actorClient: "web",
      cycleIndex: 1,
      taskId: taskId ?? null,
      workspaceId: task?.workspaceId ?? null,
    })
    .returning({ id: pomodoroSessions.id });
  for (const [pausedAt, resumedAt] of pauses) {
    await db.insert(pomodoroPauses).values({ sessionId: row!.id, pausedAt, resumedAt });
  }
}
