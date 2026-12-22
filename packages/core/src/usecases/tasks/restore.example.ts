import type { UseCaseExample } from "../../../test/events";
import type { restoreTask } from "./restore";
import { trashTask } from "./trash";

export const example: UseCaseExample<Parameters<typeof restoreTask>[1]> = {
  input: async (world, db) => {
    const actor = {
      via: "session" as const,
      userId: world.people.member,
      activeWorkspaceId: world.workspaces.foc,
    };
    await trashTask(db, { actor, taskId: world.work.tasks.portada.id });
    return { actor, taskId: world.work.tasks.portada.id };
  },
  emits: ["task.restored"],
};
