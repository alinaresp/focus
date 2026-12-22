import type { UseCaseExample } from "../../../test/events";
import type { createTask } from "./create";

export const example: UseCaseExample<Parameters<typeof createTask>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    boardId: world.work.boards.tablero.boardId,
    title: "Revisar la portada",
  }),
  emits: ["task.created"],
};
