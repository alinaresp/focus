import type { UseCaseExample } from "../../../test/events";
import type { renameWorkspace } from "./rename";

export const example: UseCaseExample<Parameters<typeof renameWorkspace>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.admin, activeWorkspaceId: world.workspaces.foc },
    workspaceId: world.workspaces.foc,
    name: "Foco renombrado",
  }),
  emits: ["workspace.renamed"],
};
