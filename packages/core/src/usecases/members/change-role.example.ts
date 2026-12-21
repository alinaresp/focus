import type { UseCaseExample } from "../../../test/events";
import type { changeMemberRole } from "./change-role";

export const example: UseCaseExample<Parameters<typeof changeMemberRole>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.owner, activeWorkspaceId: world.workspaces.foc },
    workspaceId: world.workspaces.foc,
    userId: world.people.member,
    role: "admin",
  }),
  emits: ["member.role_changed"],
};
