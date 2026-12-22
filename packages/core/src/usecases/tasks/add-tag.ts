// Añadir un tag del workspace a una tarea: quien tiene `task.write`. Un tag de otro workspace no
// existe; añadir uno que ya tiene no cambia nada.
import { and, eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { tags, taskTags } from "../../db/schema/work";
import { NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { uuidOrNull } from "../../schemas/id";
import { tagVisibleTo } from "../../work/tag-visibility";
import { writableTask } from "../../work/tasks";
import { NothingChanged, writeUseCase } from "../define";

export const addTag = writeUseCase(
  "tasks.add-tag",
  async ({ tx, emit }, input: { actor: Actor; taskId: string; tagId: string }) => {
    const task = await writableTask(tx, input.actor, input.taskId);
    const tagId = uuidOrNull(input.tagId);
    if (tagId === null) throw new NotFound("tag");
    // `FOR KEY SHARE`: el tag no se borra hasta que esto confirme.
    const [tag] = await tx
      .select({ id: tags.id, name: tags.name, workspaceId: tags.workspaceId })
      .from(tags)
      .where(and(eq(tags.id, tagId), eq(tags.workspaceId, task.workspaceId)))
      .for("key share");
    if (tag === undefined || !(await tagVisibleTo(tx, input.actor, tag))) throw new NotFound("tag");
    const inserted = await tx
      .insert(taskTags)
      .values({ taskId: task.taskId, tagId: tag.id, workspaceId: task.workspaceId })
      .onConflictDoNothing()
      .returning({ tagId: taskTags.tagId });
    if (inserted.length === 0) throw new NothingChanged(undefined);
    await emit({
      type: "task.tag_added",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title: task.title, tagId: tag.id, name: tag.name },
    });
  },
);
