import type { UseCaseExample } from "../../../test/events";
import type { deleteColumn } from "./delete";

export const example: UseCaseExample<Parameters<typeof deleteColumn>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.admin, activeWorkspaceId: world.workspaces.foc },
    columnId: world.work.boards.tablero.columns.closed,
  }),
  emits: ["column.deleted"],
};
