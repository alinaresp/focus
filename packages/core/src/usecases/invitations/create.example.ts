import type { UseCaseExample } from "../../../test/events";
import type { createInvitation } from "./create";

export const example: UseCaseExample<Parameters<typeof createInvitation>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.owner, activeWorkspaceId: world.workspaces.foc },
    workspaceId: world.workspaces.foc,
    email: "  Nueva@Foco.test ",
    role: "member",
  }),
  emits: ["invitation.created"],
};
