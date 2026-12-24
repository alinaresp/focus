// Cambiar los ajustes de foco de la cuenta (PRD §10): solo los campos que llegan, dentro de sus
// límites. Valen desde la siguiente sesión; la activa conserva sus minutos.
import type { Actor } from "../../auth/can";
import { pomodoroSettings } from "../../db/schema/focus";
import { Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { focusAccount, focusTurn } from "../../focus/session";
import { type FocusSettings, focusSettings } from "../../focus/settings";
import { type FocusSettingsChange, focusSettingsChange } from "../../focus/values";
import { NothingChanged, writeUseCase } from "../define";

export const updateFocusSettings = writeUseCase(
  "focus.updateSettings",
  async (
    { tx, emit },
    input: { actor: Actor; changes: FocusSettingsChange },
  ): Promise<FocusSettings> => {
    const parsed = focusSettingsChange.safeParse(input.changes);
    if (!parsed.success) {
      throw new Invalid(
        "settings_invalid",
        parsed.error.issues.map((issue) => String(issue.path[0] ?? "")),
      );
    }
    const userId = await focusAccount(tx, input.actor);
    await focusTurn(tx, userId);
    const before = await focusSettings(tx, userId);
    const changed = Object.entries(parsed.data).filter(
      ([field, value]) => value !== undefined && value !== before[field as keyof FocusSettings],
    );
    if (changed.length === 0) throw new NothingChanged(before);
    const changes = Object.fromEntries(changed) as Partial<FocusSettings>;
    const settings = { ...before, ...changes };
    await tx
      .insert(pomodoroSettings)
      .values({ userId, ...settings })
      .onConflictDoUpdate({ target: pomodoroSettings.userId, set: changes });
    await emit({
      type: "pomodoro.settings_changed",
      workspaceId: null,
      actor: eventActor(input.actor),
      payload: { changes },
    });
    return settings;
  },
);
