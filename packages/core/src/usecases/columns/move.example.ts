import type { UseCaseExample } from "../../../test/events";
import type { moveColumn } from "./move";

export const example: UseCaseExample<Parameters<typeof moveColumn>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.admin, activeWorkspaceId: world.workspaces.foc },
    columnId: world.work.boards.tablero.columns.closed,
    afterColumnId: null,
  }),
  emits: ["column.moved"],
};
