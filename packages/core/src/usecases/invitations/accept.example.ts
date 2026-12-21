import type { UseCaseExample } from "../../../test/events";
import type { acceptInvitation } from "./accept";

export const example: UseCaseExample<Parameters<typeof acceptInvitation>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.outsider, activeWorkspaceId: null },
    invitationId: world.invitations.outsiderToFoc,
  }),
  emits: ["member.joined", "invitation.accepted"],
};
