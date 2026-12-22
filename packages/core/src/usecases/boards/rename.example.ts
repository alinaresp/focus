import type { UseCaseExample } from "../../../test/events";
import type { renameBoard } from "./rename";

export const example: UseCaseExample<Parameters<typeof renameBoard>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    boardId: world.work.boards.campana.boardId,
    name: "Campaña de otoño",
  }),
  emits: ["board.renamed"],
};
