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

  test("con un ítem que no se dio por borrado, no se borra; aunque haya los mismos", async () => {
    const { portada } = world.work.tasks;
    const { checklistId, itemIds } = await addChecklist(db, portada.id, ["Uno", "Dos"]);
    const [one, two] = itemIds as [string, string];
    // Tres se vieron; uno se quitó después, y otro ha ocupado su sitio.
    const gone = crypto.randomUUID();
    const input = { actor: session(world.people.member), taskId: portada.id, checklistId };
    const before = await eventState(db);
    // Un id mal formado no es el de ningún ítem.
    for (const seenItems of [[], [one], [one, gone], [one, "dos"], [`${two}'`, one]]) {
      const refused = deleteChecklist(db, { ...input, seenItems });
      await expect(refused).rejects.toBeInstanceOf(Conflict);
    }
    expect(await eventState(db)).toEqual(before);
    const seenItems = [one, two.toUpperCase(), gone, "tres"];
    await expectEmits(db, deleteChecklist, { ...input, seenItems }, ["checklist.deleted"]);
  });
});
