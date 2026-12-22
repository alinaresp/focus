import type { UseCaseExample } from "../../../test/events";
import type { renameColumn } from "./rename";

export const example: UseCaseExample<Parameters<typeof renameColumn>[1]> = {
  input: (world) => ({
    actor: { via: "session", userId: world.people.admin, activeWorkspaceId: world.workspaces.foc },
    columnId: world.work.boards.tablero.columns.done,
    name: "Terminado",
  }),
  emits: ["column.renamed"],
};
