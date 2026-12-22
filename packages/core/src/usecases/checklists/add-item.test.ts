import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { addChecklist } from "../../../test/checklists";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { checklistItems } from "../../db/schema/work";
import { Conflict, Invalid, NotFound } from "../../errors";
import { addChecklistItem } from "./add-item";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("añadir ítem", () => {
  test("al final de la checklist; hasta 200", async () => {
    const taskId = world.work.tasks.portada.id;
    const { checklistId } = await addChecklist(db, taskId, ["Primero"]);
    const actor = session(world.people.member);
    await expectEmits(db, addChecklistItem, { actor, taskId, checklistId, text: "Segundo" }, [
      "checklist.item_added",
    ]);
    const rows = await db
      .select({ text: checklistItems.text })
      .from(checklistItems)
      .where(eq(checklistItems.checklistId, checklistId))
      .orderBy(checklistItems.position);
    expect(rows.map((row) => row.text)).toEqual(["Primero", "Segundo"]);
    await db.insert(checklistItems).values(
      Array.from({ length: 198 }, (_, i) => ({
        checklistId,
        text: `Ítem ${i}`,
        position: `b${String(i).padStart(3, "0")}`,
      })),
    );
    await expect(
      addChecklistItem(db, { actor, taskId, checklistId, text: "Sobra" }),
    ).rejects.toBeInstanceOf(Conflict);
  });

  test("en una checklist de otra tarea no existe; texto vacío o de más de 500, Invalid", async () => {
    const { portada, texto } = world.work.tasks;
    const { checklistId } = await addChecklist(db, portada.id);
    const actor = session(world.people.member);
    await expect(
      addChecklistItem(db, { actor, taskId: texto.id, checklistId, text: "X" }),
    ).rejects.toBeInstanceOf(NotFound);
    for (const text of ["", "x".repeat(501)]) {
      await expect(
        addChecklistItem(db, { actor, taskId: portada.id, checklistId, text }),
      ).rejects.toBeInstanceOf(Invalid);
    }
  });
});
