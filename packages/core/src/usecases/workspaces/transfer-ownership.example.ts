import type { UseCaseExample } from "../../../test/events";
import type { transferOwnership } from "./transfer-ownership";

export const example: UseCaseExample<Parameters<typeof transferOwnership>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.owner, activeWorkspaceId: world.workspaces.foc },
    workspaceId: world.workspaces.foc,
    toUserId: world.people.admin,
    confirmKey: "foc",
  }),
  emits: ["workspace.ownership_transferred"],
};
