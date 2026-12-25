// Borrar una checklist de la tarea indicada, con sus ítems: quien tiene `task.write`.
import { count, eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { checklistItems, checklists } from "../../db/schema/work";
import { Conflict } from "../../errors";
import { eventActor } from "../../events/actor";
import { checklistOf } from "../../work/checklists";
import { writableTask } from "../../work/tasks";
import { writeUseCase } from "../define";

export const deleteChecklist = writeUseCase(
  "checklists.delete",
  async (
    { tx, emit },
    input: {
      actor: Actor;
      taskId: string;
      checklistId: string;
      /** Los ítems que se dan por borrados: si ya tiene más, no se borra ninguno. */
      maxItems?: number;
    },
  ) => {
    const task = await writableTask(tx, input.actor, input.taskId);
    const checklist = await checklistOf(tx, task.taskId, input.checklistId);
    if (input.maxItems !== undefined) {
      const [{ n } = { n: 0 }] = await tx
        .select({ n: count() })
        .from(checklistItems)
        .where(eq(checklistItems.checklistId, checklist.id));
      if (n > input.maxItems) throw new Conflict("checklist_grew");
    }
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
