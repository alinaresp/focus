// Los ajustes de foco de la cuenta (PRD §10); sin cambios guardados, los valores iniciales.
import type { Actor } from "../../auth/can";
import { focusAccount } from "../../focus/session";
import { type FocusSettings, focusSettings } from "../../focus/settings";
import { readUseCase } from "../define";

export const getFocusSettings = readUseCase(
  "focus.settings",
  async (tx, input: { actor: Actor }): Promise<FocusSettings> =>
    focusSettings(tx, await focusAccount(tx, input.actor)),
);
