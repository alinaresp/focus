// Descartar la sesión activa: queda anulada y no suma tiempo dedicado ni cuenta en el ciclo (PRD §10).
// Una que ya llegó a cero está completada: no se puede descartar.
import type { Actor } from "../../auth/can";
import { Conflict } from "../../errors";
import { eventActor } from "../../events/actor";
import { closeSession, sessionToChange } from "../../focus/session";
import { type FocusState, focusState } from "../../focus/state";
import { writeUseCase } from "../define";

export const discardFocus = writeUseCase(
  "focus.discard",
  async (ctx, input: { actor: Actor; sessionId?: string }): Promise<FocusState> => {
    const { session, now, finished } = await sessionToChange(ctx.tx, input);
    if (finished !== null) throw new Conflict("focus_finished");
    await closeSession(ctx, session, "abandoned", now, eventActor(input.actor));
    return focusState(ctx.tx, input.actor);
  },
);
