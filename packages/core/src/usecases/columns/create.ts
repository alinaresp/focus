// Crear una columna al final del tablero (PRD §6.4): owner y admin.
import { generateKeyBetween } from "fractional-indexing";
import type { Actor } from "../../auth/can";
import { columns } from "../../db/schema/work";
import { Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { structureName } from "../../schemas/structure";
import { columnsOf, manageColumnsOf } from "../../work/columns";
import { columnCategory, type ColumnCategory } from "../../work/values";
import { writeUseCase } from "../define";

export const createColumn = writeUseCase(
  "columns.create",
  async (
    { tx, emit },
    input: { actor: Actor; boardId: string; name: string; category: ColumnCategory },
  ): Promise<{ columnId: string }> => {
    const scope = await manageColumnsOf(tx, input.actor, input.boardId);
    const name = structureName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    const category = columnCategory.safeParse(input.category);
    if (!category.success) throw new Invalid("category_invalid", ["category"]);
    const position = generateKeyBetween(
      (await columnsOf(tx, scope.boardId)).at(-1)?.position ?? null,
      null,
    );
    const [row] = await tx
      .insert(columns)
      .values({ boardId: scope.boardId, name: name.data, category: category.data, position })
      .returning({ id: columns.id });
    await emit({
      type: "column.created",
      workspaceId: scope.workspaceId,
      projectId: scope.projectId,
      boardId: scope.boardId,
      actor: eventActor(input.actor),
      payload: { columnId: row!.id, name: name.data, category: category.data, position },
    });
    return { columnId: row!.id };
  },
);
