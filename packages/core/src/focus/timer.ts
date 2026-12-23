// Cuándo hay que cerrar una sesión (TRD §11): lo lee quien programa el job `pomodoro.complete`.
import type { Tx } from "../db/client";
import { deadline } from "./elapsed";
import { activeSession } from "./session";

export interface FocusTimer {
  sessionId: string;
  /** Sube en cada pausa y reanudación: un job con otra ya no cierra la sesión. */
  generation: number;
  at: string;
}

/** El temporizador de la sesión si está en marcha; `null` en pausa o cerrada. */
export async function runningTimer(tx: Tx, sessionId: string): Promise<FocusTimer | null> {
  const session = await activeSession(tx, { sessionId });
  const at = session === null ? null : deadline(session);
  if (session === null || at === null) return null;
  return { sessionId, generation: session.timerGeneration, at: at.toString() };
}
