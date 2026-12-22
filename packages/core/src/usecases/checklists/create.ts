// Crear una checklist al final de las de una tarea: quien tiene `task.write`; hasta 20 por tarea.
import { count, desc, eq } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import type { Actor } from "../../auth/can";
import { checklists } from "../../db/schema/work";
import { Conflict, Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { taskTitle } from "../../schemas/task";
import { MAX_CHECKLISTS_PER_TASK } from "../../work/task-limits";
import { writableTask } from "../../work/tasks";
import { writeUseCase } from "../define";

export const createChecklist = writeUseCase(
  "checklists.create",
  async (
    { tx, emit },
    input: { actor: Actor; taskId: string; name: string },
  ): Promise<{ checklistId: string }> => {
    const name = taskTitle.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    // Con la tarea bloqueada, el recuento y la última posición no cambian hasta confirmar.
    const task = await writableTask(tx, input.actor, input.taskId);
    const [{ n } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(checklists)
      .where(eq(checklists.taskId, task.taskId));
    if (n >= MAX_CHECKLISTS_PER_TASK) throw new Conflict("too_many_checklists");
    const [last] = await tx
      .select({ position: checklists.position })
      .from(checklists)
      .where(eq(checklists.taskId, task.taskId))
      .orderBy(desc(checklists.position))
      .limit(1);
    const [row] = await tx
      .insert(checklists)
      .values({
        taskId: task.taskId,
        title: name.data,
        position: generateKeyBetween(last?.position ?? null, null),
      })
      .returning({ id: checklists.id });
    await emit({
      type: "checklist.created",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title: task.title, checklistId: row!.id, name: name.data },
    });
    return { checklistId: row!.id };
  },
);
