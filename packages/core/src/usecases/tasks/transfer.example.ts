import type { UseCaseExample } from "../../../test/events";
import type { transferTask } from "./transfer";

export const example: UseCaseExample<Parameters<typeof transferTask>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    taskId: world.work.tasks.texto.id,
    boardId: world.work.boards.campana.boardId,
  }),
  emits: ["task.transferred"],
};
