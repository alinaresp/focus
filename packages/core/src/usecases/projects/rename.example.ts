import type { UseCaseExample } from "../../../test/events";
import type { renameProject } from "./rename";

export const example: UseCaseExample<Parameters<typeof renameProject>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    projectId: world.resources.project,
    name: "Producto 2027",
  }),
  emits: ["project.renamed"],
};
