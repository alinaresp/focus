import type { UseCaseExample } from "../../../test/events";
import type { archiveProject } from "./archive";

export const example: UseCaseExample<Parameters<typeof archiveProject>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.admin, activeWorkspaceId: world.workspaces.foc },
    projectId: world.spare.focProject,
  }),
  emits: ["project.archived"],
};
