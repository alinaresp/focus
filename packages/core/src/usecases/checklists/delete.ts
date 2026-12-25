// Borrar una checklist de la tarea indicada, con sus ítems: quien tiene `task.write`.
import { and, eq, notInArray } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { checklistItems, checklists } from "../../db/schema/work";
import { Conflict } from "../../errors";
import { eventActor } from "../../events/actor";
import { uuidOrNull } from "../../schemas/id";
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
      /** Los ítems que se dan por borrados: si ya tiene otro, no se borra ninguno. */
      seenItems?: readonly string[];
    },
  ) => {
    const task = await writableTask(tx, input.actor, input.taskId);
    const checklist = await checklistOf(tx, task.taskId, input.checklistId);
    if (input.seenItems !== undefined) {
      const seen = input.seenItems.map(uuidOrNull).filter((id) => id !== null);
      const [unseen] = await tx
        .select({ id: checklistItems.id })
        .from(checklistItems)
        .where(
          and(eq(checklistItems.checklistId, checklist.id), notInArray(checklistItems.id, seen)),
        )
        .limit(1);
      if (unseen !== undefined) throw new Conflict("checklist_grew");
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
