import type { UseCaseExample } from "../../../test/events";
import { addBoard } from "../../../test/work";
import type { deleteBoard } from "./delete";

export const example: UseCaseExample<Parameters<typeof deleteBoard>[1]> = {
  input: async (world, db) => ({
    actor: { via: "session", userId: world.people.admin, activeWorkspaceId: world.workspaces.foc },
    boardId: (
      await addBoard(db, {
        workspaceId: world.workspaces.foc,
        projectId: world.resources.project,
        name: "Vacío",
        slug: "vacio",
      })
    ).boardId,
  }),
  emits: ["board.deleted"],
};
