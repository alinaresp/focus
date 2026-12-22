import type { UseCaseExample } from "../../../test/events";
import type { createTag } from "./create";

export const example: UseCaseExample<Parameters<typeof createTag>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    workspaceId: world.workspaces.foc,
    name: "Urgente",
  }),
  emits: ["tag.created"],
};
