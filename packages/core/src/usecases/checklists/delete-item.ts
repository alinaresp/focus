// Borrar un ítem de una checklist de la tarea indicada: quien tiene `task.write`.
import { eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { checklistItems } from "../../db/schema/work";
import { eventActor } from "../../events/actor";
import { itemOf } from "../../work/checklists";
import { writableTask } from "../../work/tasks";
import { writeUseCase } from "../define";

export const deleteChecklistItem = writeUseCase(
  "checklists.delete-item",
  async ({ tx, emit }, input: { actor: Actor; taskId: string; itemId: string }) => {
    const task = await writableTask(tx, input.actor, input.taskId);
    const item = await itemOf(tx, task.taskId, input.itemId);
    await tx.delete(checklistItems).where(eq(checklistItems.id, item.id));
    await emit({
      type: "checklist.item_deleted",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title: task.title, checklistId: item.checklistId, itemId: item.id },
    });
  },
);
