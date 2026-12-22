import type { UseCaseExample } from "../../../test/events";
import type { createBoard } from "./create";

export const example: UseCaseExample<Parameters<typeof createBoard>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    projectId: world.resources.project,
    folderId: world.work.folders.lanzamiento,
    name: "Prensa",
  }),
  emits: ["board.created"],
};
