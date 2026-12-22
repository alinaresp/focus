// Checklists e ítems se resuelven siempre desde su tarea (PRD §7.2): un id de checklist o de ítem de
// otra tarea, aunque sea del mismo tablero, no existe para la tarea indicada
// (idor.checklist-item-of-other-task). La tarea ya está bloqueada por `writableTask`.
import { and, eq } from "drizzle-orm";
import type { Tx } from "../db/client";
import { checklistItems, checklists } from "../db/schema/work";
import { NotFound } from "../errors";
import { uuidOrNull } from "../schemas/id";

export async function checklistOf(tx: Tx, taskId: string, checklistId: string) {
  const id = uuidOrNull(checklistId);
  if (id === null) throw new NotFound("checklist");
  const [row] = await tx
    .select({ id: checklists.id, title: checklists.title })
    .from(checklists)
    .where(and(eq(checklists.id, id), eq(checklists.taskId, taskId)));
  if (row === undefined) throw new NotFound("checklist");
  return row;
}

export async function itemOf(tx: Tx, taskId: string, itemId: string) {
  const id = uuidOrNull(itemId);
  if (id === null) throw new NotFound("checklist_item");
  const [row] = await tx
    .select({
      id: checklistItems.id,
      checklistId: checklistItems.checklistId,
      text: checklistItems.text,
      done: checklistItems.done,
    })
    .from(checklistItems)
    .innerJoin(checklists, eq(checklists.id, checklistItems.checklistId))
    .where(and(eq(checklistItems.id, id), eq(checklists.taskId, taskId)));
  if (row === undefined) throw new NotFound("checklist_item");
  return row;
}
