import type { UseCaseExample } from "../../../test/events";
import type { createProject } from "./create";

export const example: UseCaseExample<Parameters<typeof createProject>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    workspaceId: world.workspaces.foc,
    name: "Lanzamiento de otoño",
  }),
  emits: ["project.created"],
};
