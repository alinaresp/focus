// Cerrar una sesión que llegó a cero (TRD §11): lo hace el sistema con el job `pomodoro.complete`.
// Solo si la sesión sigue en marcha y en la generación del job: uno de antes de una pausa, aunque ya
// se estuviera ejecutando, no cierra la sesión reanudada. Termina en su instante exacto, no en el del
// job. Si el job se adelantó, dice cuándo volver.
import { deadline, finishedAt } from "../../focus/elapsed";
import { autoStart } from "../../focus/auto-start";
import { activeSession, closeSession, lockActiveSession, nowAfter } from "../../focus/session";
import { NothingChanged, writeUseCase } from "../define";

/** Más tarde que esto (el worker estuvo parado) no se inicia nada solo: quizá ya no hay nadie
 * delante. */
const MAX_DELAY_SECONDS = 60;

export interface CompleteOutcome {
  completed: boolean;
  /** El job llegó antes de tiempo: hay que volver en este instante. */
  retryAt: string | null;
}

export const completeFocus = writeUseCase(
  "focus.complete",
  async (ctx, input: { sessionId: string; generation: number }): Promise<CompleteOutcome> => {
    const { sessionId, generation } = input;
    const seen = await activeSession(ctx.tx, { sessionId });
    const session = seen === null ? null : await lockActiveSession(ctx.tx, seen.userId);
    if (
      session === null ||
      session.id !== sessionId ||
      session.status !== "running" ||
      session.timerGeneration !== generation
    ) {
      throw new NothingChanged<CompleteOutcome>({ completed: false, retryAt: null });
    }
    const now = await nowAfter(ctx.tx, session);
    const finished = finishedAt(session, now);
    if (finished === null) {
      const retryAt = deadline(session)?.toString() ?? null;
      throw new NothingChanged<CompleteOutcome>({ completed: false, retryAt });
    }
    const { userId } = session;
    await closeSession(ctx, session, "completed", finished, { userId, client: "system" });
    if (finished.until(now).total("seconds") <= MAX_DELAY_SECONDS) {
      await autoStart(ctx, session, now);
    }
    return { completed: true, retryAt: null };
  },
);
