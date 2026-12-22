import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { addChecklist } from "../../../test/checklists";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { checklists } from "../../db/schema/work";
import { NotFound } from "../../errors";
import { renameChecklist } from "./rename";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("renombrar checklist", () => {
  test("la de la tarea indicada; la de otra tarea no existe", async () => {
    const { portada, texto } = world.work.tasks;
    const { checklistId } = await addChecklist(db, portada.id);
    const actor = session(world.people.member);
    await expect(
      renameChecklist(db, { actor, taskId: texto.id, checklistId, name: "X" }),
    ).rejects.toBeInstanceOf(NotFound);
    await expectEmits(
      db,
      renameChecklist,
      { actor, taskId: portada.id, checklistId, name: "Revisión" },
      ["checklist.renamed"],
    );
    const [row] = await db.select().from(checklists).where(eq(checklists.id, checklistId));
    expect(row?.title).toBe("Revisión");
  });
});
