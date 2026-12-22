// Marcar, desmarcar o reescribir un ítem de una checklist de la tarea indicada: quien tiene
// `task.write`. El ítem se busca desde la tarea: el de otra tarea no existe
// (idor.checklist-item-of-other-task).
import { eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { checklistItems } from "../../db/schema/work";
import { Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { checklistItemText } from "../../schemas/task";
import { itemOf } from "../../work/checklists";
import { writableTask } from "../../work/tasks";
import { NothingChanged, writeUseCase } from "../define";

export const updateChecklistItem = writeUseCase(
  "checklists.update-item",
  async (
    { tx, emit },
    input: { actor: Actor; taskId: string; itemId: string; text?: string; done?: boolean },
  ) => {
    let text: string | undefined;
    if (input.text !== undefined) {
      const parsed = checklistItemText.safeParse(input.text);
      if (!parsed.success) throw new Invalid("text_invalid", ["text"]);
      text = parsed.data;
    }
    if (input.done !== undefined && typeof input.done !== "boolean") {
      throw new Invalid("done_invalid", ["done"]);
    }
    if (text === undefined && input.done === undefined) throw new Invalid("no_changes", []);

    const task = await writableTask(tx, input.actor, input.taskId);
    const item = await itemOf(tx, task.taskId, input.itemId);
    const changes: { text?: string; done?: boolean } = {};
    if (text !== undefined && text !== item.text) changes.text = text;
    if (input.done !== undefined && input.done !== item.done) changes.done = input.done;
    if (Object.keys(changes).length === 0) throw new NothingChanged(undefined);
    await tx.update(checklistItems).set(changes).where(eq(checklistItems.id, item.id));
    await emit({
      type: "checklist.item_updated",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: {
        title: task.title,
        checklistId: item.checklistId,
        itemId: item.id,
        ...(changes.text === undefined ? {} : { textChanged: true as const }),
        ...(changes.done === undefined ? {} : { done: changes.done }),
      },
    });
  },
);
