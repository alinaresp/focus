import type { UseCaseExample } from "../../../test/events";
import { tags } from "../../db/schema/work";
import type { renameTag } from "./rename";

export const example: UseCaseExample<Parameters<typeof renameTag>[1]> = {
  input: async (world, db) => {
    const [tag] = await db
      .insert(tags)
      .values({ workspaceId: world.workspaces.foc, name: "urgente" })
      .returning({ id: tags.id });
    return {
      actor: {
        via: "session",
        userId: world.people.member,
        activeWorkspaceId: world.workspaces.foc,
      },
      tagId: tag!.id,
      name: "Urgente",
    };
  },
  emits: ["tag.renamed"],
};
