import type { UseCaseExample } from "../../../test/events";
import type { deleteWorkspace } from "./delete";

export const example: UseCaseExample<Parameters<typeof deleteWorkspace>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.owner, activeWorkspaceId: world.workspaces.foc },
    workspaceId: world.workspaces.foc,
    confirmKey: "FOC",
  }),
  emits: ["workspace.deleted"],
};
