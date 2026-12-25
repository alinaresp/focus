// Inicio automático (PRD §10): completar un foco inicia el descanso y terminar un descanso, el
// siguiente foco, cada uno si la cuenta lo tiene activado.
import { and, desc, eq } from "drizzle-orm";
import type { Actor } from "../auth/can";
import type { Tx } from "../db/client";
import { pomodoroSessions } from "../db/schema/focus";
import { Conflict, NotFound } from "../errors";
import type { WriteContext } from "../usecases/define";
import type { ResolvedTask } from "../work/tasks";
import { stepAfter } from "./cycle";
import { openSession, type StoredSession } from "./session";
import { focusSettings } from "./settings";
import { taskToFocus } from "./task";
import type { SessionKind } from "./values";

/** La tarea del foco al que siguió el descanso, si la cuenta aún puede leerla y no está en la
 * papelera ni en un proyecto archivado: el siguiente foco sigue con ella. */
async function taskToContinue(tx: Tx, rest: StoredSession): Promise<ResolvedTask | null> {
  if (rest.cycleIndex === 0) return null;
  const [focus] = await tx
    .select({ taskId: pomodoroSessions.taskId })
    .from(pomodoroSessions)
    .where(
      and(
        eq(pomodoroSessions.userId, rest.userId),
        eq(pomodoroSessions.kind, "focus"),
        eq(pomodoroSessions.status, "completed"),
      ),
    )
    .orderBy(desc(pomodoroSessions.startedAt), desc(pomodoroSessions.id))
    .limit(1);
  if (focus === undefined || focus.taskId === null) return null;
  // Con los permisos de la cuenta hoy, no los del sistema.
  const actor: Actor = { via: "session", userId: rest.userId, activeWorkspaceId: null };
  try {
    return await taskToFocus(tx, actor, focus.taskId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof Conflict) return null;
    throw error;
  }
}

/** Tras completar `closed`, inicia ahora lo que toca si la cuenta lo tiene automático. */
export async function autoStart(
  ctx: WriteContext,
  closed: StoredSession,
  now: Temporal.Instant,
): Promise<void> {
  const settings = await focusSettings(ctx.tx, closed.userId);
  const last = { kind: closed.kind as SessionKind, cycleIndex: closed.cycleIndex };
  const kind = last.kind === "focus" ? "break" : "focus";
  if (!(kind === "break" ? settings.autoStartBreak : settings.autoStartFocus)) return;
  const step = stepAfter(last, kind, settings);
  // Si otro cliente ya inició una, vale la suya.
  await openSession(ctx, {
    userId: closed.userId,
    kind,
    cycleIndex: step.cycleIndex,
    minutes: step.minutes,
    task: kind === "focus" ? await taskToContinue(ctx.tx, closed) : null,
    at: now,
    actor: { userId: closed.userId, client: "system" },
  });
}
