// Checklists de prueba creadas directamente en la base, para preparar los casos de uso.
import { checklistItems, checklists } from "../src/db/schema/work";
import type { TestDb } from "./db";

export async function addChecklist(
  db: TestDb,
  taskId: string,
  items: string[] = [],
): Promise<{ checklistId: string; itemIds: string[] }> {
  const [checklist] = await db
    .insert(checklists)
    .values({ taskId, title: "Despliegue", position: "a0" })
    .returning({ id: checklists.id });
  const checklistId = checklist!.id;
  const itemIds: string[] = [];
  for (const [i, text] of items.entries()) {
    const [item] = await db
      .insert(checklistItems)
      .values({ checklistId, text, position: `a${i}` })
      .returning({ id: checklistItems.id });
    itemIds.push(item!.id);
  }
  return { checklistId, itemIds };
}
