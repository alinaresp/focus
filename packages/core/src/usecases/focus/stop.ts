// Detener la sesión activa: queda completada y cuenta sus minutos reales, sin las pausas (PRD §10).
// Si ya había llegado a cero, termina en ese instante, no cuando se pulsa.
import type { Actor } from "../../auth/can";
import { eventActor } from "../../events/actor";
import { closeSession, sessionToChange } from "../../focus/session";
import { type FocusState, focusState } from "../../focus/state";
import { writeUseCase } from "../define";

export const stopFocus = writeUseCase(
  "focus.stop",
  async (ctx, input: { actor: Actor; sessionId?: string }): Promise<FocusState> => {
    const { session, now, finished } = await sessionToChange(ctx.tx, input);
    await closeSession(ctx, session, "completed", finished ?? now, eventActor(input.actor));
    return focusState(ctx.tx, input.actor);
  },
);
