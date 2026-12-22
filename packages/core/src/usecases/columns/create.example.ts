import type { UseCaseExample } from "../../../test/events";
import type { createColumn } from "./create";

export const example: UseCaseExample<Parameters<typeof createColumn>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.admin, activeWorkspaceId: world.workspaces.foc },
    boardId: world.work.boards.tablero.boardId,
    name: "Revisión",
    category: "active",
  }),
  emits: ["column.created"],
};
