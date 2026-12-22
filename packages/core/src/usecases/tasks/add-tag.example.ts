import type { UseCaseExample } from "../../../test/events";
import { tags } from "../../db/schema/work";
import type { addTag } from "./add-tag";

export const example: UseCaseExample<Parameters<typeof addTag>[1]> = {
  input: async (world, db) => {
    const [tag] = await db
      .insert(tags)
      .values({ workspaceId: world.workspaces.foc, name: "Urgente" })
      .returning({ id: tags.id });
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
  emits: ["task.tag_added"],
};
