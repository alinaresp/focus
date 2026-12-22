import type { UseCaseExample } from "../../../test/events";
import { addFolder } from "../../../test/work";
import type { deleteFolder } from "./delete";

export const example: UseCaseExample<Parameters<typeof deleteFolder>[1]> = {
  input: async (world, db) => ({
    actor: { via: "session", userId: world.people.admin, activeWorkspaceId: world.workspaces.foc },
    folderId: await addFolder(db, {
      projectId: world.resources.project,
      name: "Vacía",
      position: "a5",
    }),
  }),
  emits: ["folder.deleted"],
};
