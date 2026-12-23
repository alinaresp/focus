// Detener la sesión activa: queda completada y cuenta sus minutos reales, sin las pausas (PRD §10).
// Si ya había llegado a cero, termina en ese instante, no cuando se pulsa. Detener un foco inicia el
// descanso si es automático; detener un descanso es saltárselo: no inicia nada (FLUJO §12).
import type { Actor } from "../../auth/can";
import { eventActor } from "../../events/actor";
import { autoStart } from "../../focus/auto-start";
import { closeSession, sessionToChange } from "../../focus/session";
import { type FocusState, focusState } from "../../focus/state";
import { writeUseCase } from "../define";

export const stopFocus = writeUseCase(
  "focus.stop",
  async (ctx, input: { actor: Actor; sessionId?: string }): Promise<FocusState> => {
    const { session, now, finished } = await sessionToChange(ctx.tx, input);
    await closeSession(ctx, session, "completed", finished ?? now, eventActor(input.actor));
    if (session.kind === "focus") await autoStart(ctx, session, now);
    return focusState(ctx.tx, input.actor);
  },
);
