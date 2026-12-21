import type { UseCaseExample } from "../../../test/events";
import type { removeMember } from "./remove";

export const example: UseCaseExample<Parameters<typeof removeMember>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.admin, activeWorkspaceId: world.workspaces.foc },
    workspaceId: world.workspaces.foc,
    userId: world.people.guestView,
  }),
  emits: ["member.removed"],
};
