// Checklists de una tarea (PRD §7.2): cada llamada nombra la tarea, que `core` resuelve y autoriza.
import {
  addChecklistItem,
  createChecklist,
  deleteChecklist,
  deleteChecklistItem,
  renameChecklist,
  updateChecklistItem,
  MAX_ITEMS_PER_CHECKLIST,
} from "@foco/core";
import { z } from "zod";
import { router, writeProcedure } from "../trpc";
import { given, id, lineInput } from "./inputs";

const checklist = z.strictObject({ taskId: id, checklistId: id });
const item = z.strictObject({ taskId: id, itemId: id });

export const checklistsRouter = router({
  create: writeProcedure
    .input(z.strictObject({ taskId: id, name: lineInput }))
    .mutation(({ ctx, input }) =>
      createChecklist(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  rename: writeProcedure
    .input(checklist.extend({ name: lineInput }))
    .mutation(({ ctx, input }) =>
      renameChecklist(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  delete: writeProcedure
    .input(checklist.extend({ seenItems: z.array(id).max(MAX_ITEMS_PER_CHECKLIST).optional() }))
    .mutation(({ ctx, input }) =>
      deleteChecklist(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  addItem: writeProcedure
    .input(checklist.extend({ text: lineInput }))
    .mutation(({ ctx, input }) =>
      addChecklistItem(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  updateItem: writeProcedure
    .input(item.extend({ text: lineInput.optional(), done: z.boolean().optional() }))
    .mutation(({ ctx, input }) =>
      updateChecklistItem(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  deleteItem: writeProcedure
    .input(item)
    .mutation(({ ctx, input }) =>
      deleteChecklistItem(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
});
