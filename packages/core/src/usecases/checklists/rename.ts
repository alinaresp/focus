// Renombrar una checklist de la tarea indicada: quien tiene `task.write`.
import { eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { checklists } from "../../db/schema/work";
import { Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { taskTitle } from "../../schemas/task";
import { checklistOf } from "../../work/checklists";
import { writableTask } from "../../work/tasks";
import { NothingChanged, writeUseCase } from "../define";

export const renameChecklist = writeUseCase(
  "checklists.rename",
  async (
    { tx, emit },
    input: { actor: Actor; taskId: string; checklistId: string; name: string },
  ) => {
    const name = taskTitle.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    const task = await writableTask(tx, input.actor, input.taskId);
    const checklist = await checklistOf(tx, task.taskId, input.checklistId);
    if (checklist.title === name.data) throw new NothingChanged(undefined);
    await tx.update(checklists).set({ title: name.data }).where(eq(checklists.id, checklist.id));
    await emit({
      type: "checklist.renamed",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title: task.title, checklistId: checklist.id, name: name.data },
    });
  },
);
