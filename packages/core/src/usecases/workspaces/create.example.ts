import type { UseCaseExample } from "../../../test/events";
import type { createWorkspace } from "./create";

export const example: UseCaseExample<Parameters<typeof createWorkspace>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.owner, activeWorkspaceId: null },
    signupEmails: ["owner@foco.test"],
    name: "Estudio Ángel",
    key: "EST",
  }),
  emits: ["workspace.created"],
};
