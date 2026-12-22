import type { UseCaseExample } from "../../../test/events";
import type { setColumnCategory } from "./set-category";

export const example: UseCaseExample<Parameters<typeof setColumnCategory>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.admin, activeWorkspaceId: world.workspaces.foc },
    columnId: world.work.boards.tablero.columns.closed,
    category: "done",
  }),
  emits: ["column.category_changed"],
};
