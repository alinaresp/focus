// Columnas de un tablero (PRD §7.3): crear, renombrar, mover, cambiar de categoría y borrar.
import {
  columnCategory,
  createColumn,
  deleteColumn,
  moveColumn,
  renameColumn,
  setColumnCategory,
} from "@foco/core";
import { z } from "zod";
import { router, sessionProcedure } from "../trpc";
import { given, id, shortText } from "./inputs";

const column = z.strictObject({ columnId: id });

export const columnsRouter = router({
  create: sessionProcedure
    .input(z.strictObject({ boardId: id, name: shortText, category: columnCategory }))
    .mutation(({ ctx, input }) =>
      createColumn(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  rename: sessionProcedure
    .input(column.extend({ name: shortText }))
    .mutation(({ ctx, input }) =>
      renameColumn(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  move: sessionProcedure
    .input(column.extend({ afterColumnId: id.nullable() }))
    .mutation(({ ctx, input }) =>
      moveColumn(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  setCategory: sessionProcedure
    .input(column.extend({ category: columnCategory }))
    .mutation(({ ctx, input }) =>
      setColumnCategory(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  delete: sessionProcedure
    .input(column.extend({ targetColumnId: id.nullable().optional() }))
    .mutation(({ ctx, input }) =>
      deleteColumn(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
});
