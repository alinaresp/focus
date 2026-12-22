import { addChecklist } from "../../../test/checklists";
import type { UseCaseExample } from "../../../test/events";
import type { addChecklistItem } from "./add-item";

export const example: UseCaseExample<Parameters<typeof addChecklistItem>[1]> = {
  input: async (world, db) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    taskId: world.work.tasks.portada.id,
    checklistId: (await addChecklist(db, world.work.tasks.portada.id)).checklistId,
    text: "Avisar al equipo",
  }),
  emits: ["checklist.item_added"],
};
