import type { UseCaseExample } from "../../../test/events";
import type { trashTask } from "./trash";

export const example: UseCaseExample<Parameters<typeof trashTask>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    taskId: world.work.tasks.portada.id,
  }),
  emits: ["task.trashed"],
};
