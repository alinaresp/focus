import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { addChecklist } from "../../../test/checklists";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { checklistItems, checklists } from "../../db/schema/work";
import { Conflict, NotFound } from "../../errors";
import { deleteChecklist } from "./delete";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("borrar checklist", () => {
  test("con sus ítems; la de otra tarea no existe", async () => {
    const { portada, texto } = world.work.tasks;
    const { checklistId } = await addChecklist(db, portada.id, ["Uno", "Dos"]);
    const actor = session(world.people.member);
    await expect(
      deleteChecklist(db, { actor, taskId: texto.id, checklistId }),
    ).rejects.toBeInstanceOf(NotFound);
    await expectEmits(db, deleteChecklist, { actor, taskId: portada.id, checklistId }, [
      "checklist.deleted",
    ]);
    expect(await db.select().from(checklists).where(eq(checklists.id, checklistId))).toEqual([]);
    expect(
      await db.select().from(checklistItems).where(eq(checklistItems.checklistId, checklistId)),
    ).toEqual([]);
  });

  test("con más ítems de los que se dieron por borrados, no se borra", async () => {
    const { portada } = world.work.tasks;
    const { checklistId } = await addChecklist(db, portada.id, ["Uno", "Dos"]);
    const input = { actor: session(world.people.member), taskId: portada.id, checklistId };
    const before = await eventState(db);
    for (const maxItems of [0, 1]) {
      const refused = deleteChecklist(db, { ...input, maxItems });
      await expect(refused).rejects.toBeInstanceOf(Conflict);
    }
    expect(await eventState(db)).toEqual(before);
    await expectEmits(db, deleteChecklist, { ...input, maxItems: 2 }, ["checklist.deleted"]);
  });
});
