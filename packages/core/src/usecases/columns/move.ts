// Reordenar una columna: owner y admin. Se coloca justo después de `afterColumnId` (otra columna del
// mismo tablero) o la primera con `null`; solo se escribe su fila (fractional-indexing).
import { eq } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import type { Actor } from "../../auth/can";
import { columns } from "../../db/schema/work";
import { Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { uuidOrNull } from "../../schemas/id";
import { columnsOf, manageColumn } from "../../work/columns";
import { writeUseCase } from "../define";

export const moveColumn = writeUseCase(
  "columns.move",
  async (
    { tx, emit },
    input: { actor: Actor; columnId: string; afterColumnId: string | null },
  ): Promise<{ position: string }> => {
    const { scope, column } = await manageColumn(tx, input.actor, input.columnId);
    let index = -1;
    const others = (await columnsOf(tx, scope.boardId)).filter((other) => other.id !== column.id);
    if (input.afterColumnId !== null) {
      // Como lo resolvería Postgres: un UUID en mayúsculas es la misma columna.
      const after = uuidOrNull(input.afterColumnId)?.toLowerCase();
      if (after === column.id) throw new Invalid("after_self", ["afterColumnId"]);
      index = others.findIndex((other) => other.id === after);
      // Una columna de otro tablero es un destino ajeno: no existe.
      if (index === -1) throw new NotFound("column");
    }
    const position = generateKeyBetween(
      others[index]?.position ?? null,
      others[index + 1]?.position ?? null,
    );
    await tx.update(columns).set({ position }).where(eq(columns.id, column.id));
    await emit({
      type: "column.moved",
      workspaceId: scope.workspaceId,
      projectId: scope.projectId,
      boardId: scope.boardId,
      actor: eventActor(input.actor),
      payload: { columnId: column.id, position },
    });
    return { position };
  },
);
