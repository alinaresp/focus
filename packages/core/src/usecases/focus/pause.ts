// Pausar la sesión activa: el tiempo se para en la hora del servidor (TRD §11). Si ya estaba en
// pausa (dos clientes a la vez) no cambia nada; si ya llegó a cero, no hay nada que pausar.
import { eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { pomodoroPauses, pomodoroSessions } from "../../db/schema/focus";
import { Conflict } from "../../errors";
import { eventActor } from "../../events/actor";
import { emitSession, sessionToChange } from "../../focus/session";
import { type FocusState, focusState } from "../../focus/state";
import { NothingChanged, writeUseCase } from "../define";

export const pauseFocus = writeUseCase(
  "focus.pause",
  async (ctx, input: { actor: Actor; sessionId?: string }): Promise<FocusState> => {
    const { tx } = ctx;
    const { session, now, finished } = await sessionToChange(tx, input);
    if (session.status === "paused") throw new NothingChanged(await focusState(tx, input.actor));
    if (finished !== null) throw new Conflict("focus_finished");
    const pausedAt = now.toString();
    const [pause] = await tx
      .insert(pomodoroPauses)
      .values({ sessionId: session.id, pausedAt })
      .returning();
    await tx
      .update(pomodoroSessions)
      .set({ status: "paused", timerGeneration: session.timerGeneration + 1 })
      .where(eq(pomodoroSessions.id, session.id));
    const paused = { ...session, pauses: [...session.pauses, pause!] };
    await emitSession(ctx, "pomodoro.paused", paused, now, eventActor(input.actor));
    return focusState(tx, input.actor);
  },
);
