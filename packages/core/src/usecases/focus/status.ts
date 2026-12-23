// La sesión activa de la cuenta y lo que toca después, con la hora del servidor (TRD §11).
import type { Actor } from "../../auth/can";
import { type FocusState, focusState } from "../../focus/state";
import { readUseCase } from "../define";

export const focusStatus = readUseCase(
  "focus.status",
  (tx, input: { actor: Actor }): Promise<FocusState> => focusState(tx, input.actor),
);
