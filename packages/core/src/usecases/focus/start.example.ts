import type { UseCaseExample } from "../../../test/events";
import type { startFocus } from "./start";

export const example: UseCaseExample<Parameters<typeof startFocus>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: null },
    kind: "focus",
    taskId: world.work.tasks.portada.id,
  }),
  emits: ["pomodoro.started"],
};
