import type { UseCaseExample } from "../../../test/events";
import type { updateTask } from "./update";

export const example: UseCaseExample<Parameters<typeof updateTask>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    taskId: world.work.tasks.portada.id,
    changes: { priority: "high", dueDate: "2027-01-15" },
  }),
  emits: ["task.updated"],
};
