import type { UseCaseExample } from "../../../test/events";
import type { moveBoard } from "./move";

export const example: UseCaseExample<Parameters<typeof moveBoard>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    boardId: world.work.boards.tablero.boardId,
    folderId: world.work.folders.lanzamiento,
  }),
  emits: ["board.moved"],
};
