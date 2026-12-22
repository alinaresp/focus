// Quitar un tag de una tarea: quien tiene `task.write`. Quitar uno que no tiene no cambia nada; un
// tag de otro workspace no existe.
import { and, eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { tags, taskTags } from "../../db/schema/work";
import { NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { uuidOrNull } from "../../schemas/id";
import { tagVisibleTo } from "../../work/tag-visibility";
import { writableTask } from "../../work/tasks";
import { NothingChanged, writeUseCase } from "../define";

export const removeTag = writeUseCase(
  "tasks.remove-tag",
  async ({ tx, emit }, input: { actor: Actor; taskId: string; tagId: string }) => {
    const task = await writableTask(tx, input.actor, input.taskId);
    const tagId = uuidOrNull(input.tagId);
    if (tagId === null) throw new NotFound("tag");
    const [tag] = await tx
      .select({ id: tags.id, name: tags.name, workspaceId: tags.workspaceId })
      .from(tags)
      .where(and(eq(tags.id, tagId), eq(tags.workspaceId, task.workspaceId)));
    if (tag === undefined || !(await tagVisibleTo(tx, input.actor, tag))) throw new NotFound("tag");
    const deleted = await tx
      .delete(taskTags)
      .where(and(eq(taskTags.taskId, task.taskId), eq(taskTags.tagId, tag.id)))
      .returning({ tagId: taskTags.tagId });
    if (deleted.length === 0) throw new NothingChanged(undefined);
    await emit({
      type: "task.tag_removed",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title: task.title, tagId: tag.id, name: tag.name },
    });
  },
);
