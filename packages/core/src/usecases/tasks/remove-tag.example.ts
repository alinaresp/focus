import type { UseCaseExample } from "../../../test/events";
import { tags, taskTags } from "../../db/schema/work";
import type { removeTag } from "./remove-tag";

export const example: UseCaseExample<Parameters<typeof removeTag>[1]> = {
  input: async (world, db) => {
    const [tag] = await db
      .insert(tags)
      .values({ workspaceId: world.workspaces.foc, name: "Bloqueado" })
      .returning({ id: tags.id });
    await db.insert(taskTags).values({
      taskId: world.work.tasks.portada.id,
      tagId: tag!.id,
      workspaceId: world.workspaces.foc,
    });
    return {
      actor: {
        via: "session",
        userId: world.people.member,
        activeWorkspaceId: world.workspaces.foc,
      },
      taskId: world.work.tasks.portada.id,
      tagId: tag!.id,
    };
  },
  emits: ["task.tag_removed"],
};
