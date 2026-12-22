// Borrar una checklist de la tarea indicada, con sus ítems: quien tiene `task.write`.
import { eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { checklists } from "../../db/schema/work";
import { eventActor } from "../../events/actor";
import { checklistOf } from "../../work/checklists";
import { writableTask } from "../../work/tasks";
import { writeUseCase } from "../define";

export const deleteChecklist = writeUseCase(
  "checklists.delete",
  async ({ tx, emit }, input: { actor: Actor; taskId: string; checklistId: string }) => {
    const task = await writableTask(tx, input.actor, input.taskId);
    const checklist = await checklistOf(tx, task.taskId, input.checklistId);
    await tx.delete(checklists).where(eq(checklists.id, checklist.id));
    await emit({
      type: "checklist.deleted",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title: task.title, checklistId: checklist.id },
    });
  },
);
