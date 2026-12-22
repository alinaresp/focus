import type { UseCaseExample } from "../../../test/events";
import type { moveTask } from "./move";

export const example: UseCaseExample<Parameters<typeof moveTask>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    taskId: world.work.tasks.portada.id,
    columnId: world.work.boards.tablero.columns.active,
  }),
  emits: ["task.moved"],
};
