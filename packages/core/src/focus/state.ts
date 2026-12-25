// Lo que ve la cuenta de su foco (TRD §11): la sesión activa, lo que toca después y `serverNow`, con
// el que el cliente corrige su desfase. Lo devuelven la lectura y todos los cambios.
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { type Actor, can } from "../auth/can";
import type { Tx } from "../db/client";
import { pomodoroSessions } from "../db/schema/focus";
import { type CycleStep, nextStep } from "./cycle";
import { elapsedMs } from "./elapsed";
import {
  activeSession,
  focusAccount,
  lastInCycle,
  nowAfter,
  serverNow,
  sessionTask,
} from "./session";
import { focusSettings } from "./settings";
import { closedMs } from "./history";
import type { SessionKind } from "./values";

/** Sin acceso hoy a la tarea (o con un token sin `read`), o en la papelera, ni su clave ni su título. */
export type FocusTask =
  { visible: true; taskId: string; key: string; title: string } | { visible: false };

export interface FocusSession {
  id: string;
  kind: SessionKind;
  status: "running" | "paused";
  startedAt: string;
  plannedMinutes: number;
  /** Lo transcurrido en `serverNow`; en marcha, sigue sumando desde ahí. */
  elapsedMs: number;
  cycleIndex: number;
  task: FocusTask | null;
}

/** La última sesión cerrada: con ella un cliente sabe si la que veía llegó a cero o se cerró antes. */
export interface EndedSession {
  id: string;
  kind: SessionKind;
  /** Llegó a cero; `false` si se detuvo antes o se descartó. */
  finished: boolean;
  /** Cuánto hace, en `serverNow`. */
  agoMs: number;
  /** Lo que duró, sin las pausas. */
  ms: number;
  /** Con el acceso de hoy, que pudo perderse mientras contaba. */
  task: FocusTask | null;
}

export interface FocusState {
  serverNow: string;
  session: FocusSession | null;
  ended: EndedSession | null;
  /** Lo que toca al terminar la sesión activa o, si no hay, ahora. */
  next: CycleStep;
  longBreakEvery: number;
  /** Minutos de un foco según los ajustes, aunque ahora toque descanso. */
  focusMinutes: number;
  /** Si al terminar suena. */
  sound: boolean;
}

async function visibleTask(tx: Tx, actor: Actor, taskId: string): Promise<FocusTask | null> {
  const task = await sessionTask(tx, taskId);
  if (task === null) return null;
  const { key, title, trashed, ...resource } = task;
  if (trashed || !(await can(tx, actor, "task.read", { kind: "task", ...resource }))) {
    return { visible: false };
  }
  return { visible: true, taskId, key, title };
}

async function lastEnded(
  tx: Tx,
  actor: Actor,
  userId: string,
  now: Temporal.Instant,
): Promise<EndedSession | null> {
  const [row] = await tx
    .select({
      id: pomodoroSessions.id,
      kind: pomodoroSessions.kind,
      status: pomodoroSessions.status,
      plannedMinutes: pomodoroSessions.plannedMinutes,
      endedAt: pomodoroSessions.endedAt,
      ms: closedMs,
      taskId: pomodoroSessions.taskId,
    })
    .from(pomodoroSessions)
    .where(and(eq(pomodoroSessions.userId, userId), isNotNull(pomodoroSessions.endedAt)))
    .orderBy(desc(pomodoroSessions.startedAt), desc(pomodoroSessions.id))
    .limit(1);
  if (row === undefined || row.endedAt === null) return null;
  const ago = now.epochMilliseconds - Temporal.Instant.from(row.endedAt).epochMilliseconds;
  return {
    id: row.id,
    kind: row.kind as SessionKind,
    finished: row.status === "completed" && row.ms >= row.plannedMinutes * 60_000,
    agoMs: Math.max(0, ago),
    ms: row.ms,
    task: row.taskId === null ? null : await visibleTask(tx, actor, row.taskId),
  };
}

export async function focusState(tx: Tx, actor: Actor): Promise<FocusState> {
  const userId = await focusAccount(tx, actor);
  const session = await activeSession(tx, { userId });
  const now = session === null ? await serverNow(tx) : await nowAfter(tx, session);
  const settings = await focusSettings(tx, userId);
  const last =
    session === null
      ? await lastInCycle(tx, userId, now)
      : { kind: session.kind as SessionKind, cycleIndex: session.cycleIndex };
  return {
    serverNow: now.toString(),
    session:
      session === null
        ? null
        : {
            id: session.id,
            kind: session.kind as SessionKind,
            status: session.status as FocusSession["status"],
            startedAt: Temporal.Instant.from(session.startedAt).toString(),
            plannedMinutes: session.plannedMinutes,
            elapsedMs: elapsedMs(session, now),
            cycleIndex: session.cycleIndex,
            task: session.taskId === null ? null : await visibleTask(tx, actor, session.taskId),
          },
    ended: await lastEnded(tx, actor, userId, now),
    next: nextStep(last, settings),
    longBreakEvery: settings.longBreakEvery,
    focusMinutes: settings.focusMinutes,
    sound: settings.sound,
  };
}
