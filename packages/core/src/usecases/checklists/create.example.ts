import type { UseCaseExample } from "../../../test/events";
import type { createChecklist } from "./create";

export const example: UseCaseExample<Parameters<typeof createChecklist>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    taskId: world.work.tasks.portada.id,
    name: "Despliegue",
  }),
  emits: ["checklist.created"],
};
