import type { UseCaseExample } from "../../../test/events";
import type { resendInvitation } from "./resend";

export const example: UseCaseExample<Parameters<typeof resendInvitation>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.admin, activeWorkspaceId: world.workspaces.foc },
    workspaceId: world.workspaces.foc,
    invitationId: world.invitations.outsiderToFoc,
  }),
  emits: ["invitation.resent"],
};
