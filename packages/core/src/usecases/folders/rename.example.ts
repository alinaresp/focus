import type { UseCaseExample } from "../../../test/events";
import type { renameFolder } from "./rename";

export const example: UseCaseExample<Parameters<typeof renameFolder>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    folderId: world.work.folders.lanzamiento,
    name: "Lanzamiento 2027",
  }),
  emits: ["folder.renamed"],
};
