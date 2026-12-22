// Cambiar la categoría de una columna (no empezada, activa, hecha, cerrada): owner y admin. Las
// tareas que contiene pasan a contar con la categoría nueva sin moverse.
import { eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { columns } from "../../db/schema/work";
import { Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { manageColumn } from "../../work/columns";
import { columnCategory, type ColumnCategory } from "../../work/values";
import { writeUseCase } from "../define";

export const setColumnCategory = writeUseCase(
  "columns.set-category",
  async ({ tx, emit }, input: { actor: Actor; columnId: string; category: ColumnCategory }) => {
    const { scope, column } = await manageColumn(tx, input.actor, input.columnId);
    const category = columnCategory.safeParse(input.category);
    if (!category.success) throw new Invalid("category_invalid", ["category"]);
    await tx.update(columns).set({ category: category.data }).where(eq(columns.id, column.id));
    await emit({
      type: "column.category_changed",
      workspaceId: scope.workspaceId,
      projectId: scope.projectId,
      boardId: scope.boardId,
      actor: eventActor(input.actor),
      payload: { columnId: column.id, category: category.data },
    });
    return { category: category.data };
  },
);
