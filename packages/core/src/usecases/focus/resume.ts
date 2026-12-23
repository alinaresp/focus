// Reanudar la sesión en pausa: la pausa se cierra en la hora del servidor (TRD §11). Si ya estaba en
// marcha (dos clientes a la vez) no cambia nada.
import { and, eq, isNull } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { pomodoroPauses, pomodoroSessions } from "../../db/schema/focus";
import { Conflict } from "../../errors";
import { eventActor } from "../../events/actor";
import { emitSession, sessionToChange } from "../../focus/session";
import { type FocusState, focusState } from "../../focus/state";
import { NothingChanged, writeUseCase } from "../define";

export const resumeFocus = writeUseCase(
  "focus.resume",
  async (ctx, input: { actor: Actor; sessionId?: string }): Promise<FocusState> => {
    const { tx } = ctx;
    const { session, now, finished } = await sessionToChange(tx, input);
    if (finished !== null) throw new Conflict("focus_finished");
    if (session.status === "running") throw new NothingChanged(await focusState(tx, input.actor));
    const resumedAt = now.toString();
    await tx
      .update(pomodoroPauses)
      .set({ resumedAt })
      .where(and(eq(pomodoroPauses.sessionId, session.id), isNull(pomodoroPauses.resumedAt)));
    await tx
      .update(pomodoroSessions)
      .set({ status: "running", timerGeneration: session.timerGeneration + 1 })
      .where(eq(pomodoroSessions.id, session.id));
    const pauses = session.pauses.map((p) => (p.resumedAt === null ? { ...p, resumedAt } : p));
    await emitSession(
      ctx,
      "pomodoro.resumed",
      { ...session, pauses },
      now,
      eventActor(input.actor),
    );
    return focusState(tx, input.actor);
  },
);
