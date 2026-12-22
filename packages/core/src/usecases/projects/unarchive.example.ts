import { eq, sql } from "drizzle-orm";
import type { UseCaseExample } from "../../../test/events";
import { projects } from "../../db/schema/work";
import type { unarchiveProject } from "./unarchive";

export const example: UseCaseExample<Parameters<typeof unarchiveProject>[1]> = {
  input: async (world, db) => {
    await db
      .update(projects)
      .set({ archivedAt: sql`now()` as unknown as string })
      .where(eq(projects.id, world.spare.focProject));
    return {
      actor: {
        via: "session",
        userId: world.people.admin,
        activeWorkspaceId: world.workspaces.foc,
      },
      projectId: world.spare.focProject,
    };
  },
  emits: ["project.unarchived"],
};
