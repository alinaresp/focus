// Renombrar una columna: owner y admin.
import { eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { columns } from "../../db/schema/work";
import { Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { structureName } from "../../schemas/structure";
import { manageColumn } from "../../work/columns";
import { writeUseCase } from "../define";

export const renameColumn = writeUseCase(
  "columns.rename",
  async ({ tx, emit }, input: { actor: Actor; columnId: string; name: string }) => {
    const { scope, column } = await manageColumn(tx, input.actor, input.columnId);
    const name = structureName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    await tx.update(columns).set({ name: name.data }).where(eq(columns.id, column.id));
    await emit({
      type: "column.renamed",
      workspaceId: scope.workspaceId,
      projectId: scope.projectId,
      boardId: scope.boardId,
      actor: eventActor(input.actor),
      payload: { columnId: column.id, name: name.data },
    });
    return { name: name.data };
  },
);
