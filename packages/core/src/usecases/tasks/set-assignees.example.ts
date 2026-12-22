import type { UseCaseExample } from "../../../test/events";
import type { setAssignees } from "./set-assignees";

export const example: UseCaseExample<Parameters<typeof setAssignees>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    taskId: world.work.tasks.portada.id,
    userIds: [world.people.member, world.people.admin],
  }),
  emits: ["task.assignees_changed"],
};
