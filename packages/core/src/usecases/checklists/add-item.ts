// Añadir un ítem al final de una checklist de la tarea indicada: quien tiene `task.write`; hasta 200
// por checklist.
import { count, desc, eq } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import type { Actor } from "../../auth/can";
import { checklistItems } from "../../db/schema/work";
import { Conflict, Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { checklistItemText } from "../../schemas/task";
import { checklistOf } from "../../work/checklists";
import { MAX_ITEMS_PER_CHECKLIST } from "../../work/task-limits";
import { writableTask } from "../../work/tasks";
import { writeUseCase } from "../define";

export const addChecklistItem = writeUseCase(
  "checklists.add-item",
  async (
    { tx, emit },
    input: { actor: Actor; taskId: string; checklistId: string; text: string },
  ): Promise<{ itemId: string }> => {
    const text = checklistItemText.safeParse(input.text);
    if (!text.success) throw new Invalid("text_invalid", ["text"]);
    const task = await writableTask(tx, input.actor, input.taskId);
    const checklist = await checklistOf(tx, task.taskId, input.checklistId);
    const [{ n } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(checklistItems)
      .where(eq(checklistItems.checklistId, checklist.id));
    if (n >= MAX_ITEMS_PER_CHECKLIST) throw new Conflict("too_many_items");
    const [last] = await tx
      .select({ position: checklistItems.position })
      .from(checklistItems)
      .where(eq(checklistItems.checklistId, checklist.id))
      .orderBy(desc(checklistItems.position))
      .limit(1);
    const [row] = await tx
      .insert(checklistItems)
      .values({
        checklistId: checklist.id,
        text: text.data,
        position: generateKeyBetween(last?.position ?? null, null),
      })
      .returning({ id: checklistItems.id });
    await emit({
      type: "checklist.item_added",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title: task.title, checklistId: checklist.id, itemId: row!.id },
    });
    return { itemId: row!.id };
  },
);
