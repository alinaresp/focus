import { addChecklist } from "../../../test/checklists";
import type { UseCaseExample } from "../../../test/events";
import type { updateChecklistItem } from "./update-item";

export const example: UseCaseExample<Parameters<typeof updateChecklistItem>[1]> = {
  input: async (world, db) => ({
    actor: { via: "session", userId: world.people.member, activeWorkspaceId: world.workspaces.foc },
    taskId: world.work.tasks.portada.id,
    itemId: (await addChecklist(db, world.work.tasks.portada.id, ["Uno"])).itemIds[0]!,
    done: true,
  }),
  emits: ["checklist.item_updated"],
};
