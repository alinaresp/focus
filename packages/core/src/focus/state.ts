// Lo que ve la cuenta de su foco (TRD §11): la sesión activa, lo que toca después y `serverNow`, con
// el que el cliente corrige su desfase. Lo devuelven la lectura y todos los cambios.
import { type Actor, can } from "../auth/can";
import type { Tx } from "../db/client";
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
import type { SessionKind } from "./values";

/** Sin acceso hoy a la tarea (o con un token sin `read`), ni su clave ni su título. */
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

export interface FocusState {
  serverNow: string;
  session: FocusSession | null;
  /** Lo que toca al terminar la sesión activa o, si no hay, ahora. */
  next: CycleStep;
  longBreakEvery: number;
}

async function visibleTask(tx: Tx, actor: Actor, taskId: string): Promise<FocusTask | null> {
  const task = await sessionTask(tx, taskId);
  if (task === null) return null;
  const { key, title, ...resource } = task;
  if (!(await can(tx, actor, "task.read", { kind: "task", ...resource }))) {
    return { visible: false };
  }
  return { visible: true, taskId, key, title };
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
    next: nextStep(last, settings),
    longBreakEvery: settings.longBreakEvery,
  };
}
