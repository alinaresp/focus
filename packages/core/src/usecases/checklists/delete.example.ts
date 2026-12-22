import { addChecklist } from "../../../test/checklists";
import type { UseCaseExample } from "../../../test/events";
import type { deleteChecklist } from "./delete";

export const example: UseCaseExample<Parameters<typeof deleteChecklist>[1]> = {
  input: async (world, db) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    taskId: world.work.tasks.portada.id,
    checklistId: (await addChecklist(db, world.work.tasks.portada.id, ["Uno"])).checklistId,
  }),
  emits: ["checklist.deleted"],
};
