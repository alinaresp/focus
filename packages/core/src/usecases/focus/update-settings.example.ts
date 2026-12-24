import type { UseCaseExample } from "../../../test/events";
import type { updateFocusSettings } from "./update-settings";

export const example: UseCaseExample<Parameters<typeof updateFocusSettings>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: null },
    changes: { focusMinutes: 50 },
  }),
  emits: ["pomodoro.settings_changed"],
};
