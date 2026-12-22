import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { addChecklist } from "../../../test/checklists";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { checklistItems } from "../../db/schema/work";
import { NotFound } from "../../errors";
import { deleteChecklistItem } from "./delete-item";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("borrar ítem", () => {
  test("el de la tarea indicada; el de otra tarea no existe", async () => {
    const { portada, texto } = world.work.tasks;
    const { itemIds } = await addChecklist(db, portada.id, ["Uno"]);
    const itemId = itemIds[0]!;
    const actor = session(world.people.member);
    await expect(
      deleteChecklistItem(db, { actor, taskId: texto.id, itemId }),
    ).rejects.toBeInstanceOf(NotFound);
    await expectEmits(db, deleteChecklistItem, { actor, taskId: portada.id, itemId }, [
      "checklist.item_deleted",
    ]);
    expect(await db.select().from(checklistItems).where(eq(checklistItems.id, itemId))).toEqual([]);
  });
});
