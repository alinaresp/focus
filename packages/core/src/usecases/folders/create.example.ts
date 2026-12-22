import type { UseCaseExample } from "../../../test/events";
import type { createFolder } from "./create";

export const example: UseCaseExample<Parameters<typeof createFolder>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    projectId: world.resources.project,
    name: "Diseño",
  }),
  emits: ["folder.created"],
};
