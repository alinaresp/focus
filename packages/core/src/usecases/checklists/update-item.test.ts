import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { addChecklist } from "../../../test/checklists";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { addTask } from "../../../test/work";
import { checklistItems } from "../../db/schema/work";
import { Forbidden, NotFound } from "../../errors";
import { updateChecklistItem } from "./update-item";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const item = async (itemId: string) =>
  (await db.select().from(checklistItems).where(eq(checklistItems.id, itemId)))[0]!;

describe("marcar y editar ítems", () => {
  test("marcar y reescribir; repetir el mismo estado no emite", async () => {
    const taskId = world.work.tasks.portada.id;
    const { itemIds } = await addChecklist(db, taskId, ["Avisar"]);
    const itemId = itemIds[0]!;
    const actor = session(world.people.guestEdit);
    await expectEmits(db, updateChecklistItem, { actor, taskId, itemId, done: true }, [
      "checklist.item_updated",
    ]);
    const before = await eventState(db);
    await updateChecklistItem(db, { actor, taskId, itemId, done: true });
    expect(await eventState(db)).toEqual(before);
    await updateChecklistItem(db, { actor, taskId, itemId, text: "Avisar al equipo", done: false });
    expect(await item(itemId)).toMatchObject({ text: "Avisar al equipo", done: false });
  });

  test("idor.checklist-item-of-other-task: un ítem de otra tarea no existe, aunque se vean las dos", async () => {
    const { portada, texto, boceto, factura } = world.work.tasks;
    const { itemIds } = await addChecklist(db, portada.id, ["Secreto"]);
    const itemId = itemIds[0]!;
    const sibling = await addTask(db, {
      workspaceId: world.workspaces.foc,
      boardId: world.work.boards.tablero.boardId,
      columnId: world.work.boards.tablero.columns.done,
      title: "Hermana",
    });
    // Misma columna, subtarea de la propia tarea, otra tarea del tablero y una de otro workspace.
    for (const taskId of [texto.id, boceto.id, sibling.id, factura.id]) {
      const before = await eventState(db);
      await expect(
        updateChecklistItem(db, { actor: session(world.people.owner), taskId, itemId, done: true }),
      ).rejects.toBeInstanceOf(NotFound);
      expect(await item(itemId)).toMatchObject({ done: false, text: "Secreto" });
      expect(await eventState(db)).toEqual(before);
    }
    for (const bogus of [crypto.randomUUID(), "x"]) {
      await expect(
        updateChecklistItem(db, {
          actor: session(world.people.owner),
          taskId: portada.id,
          itemId: bogus,
          done: true,
        }),
      ).rejects.toBeInstanceOf(NotFound);
    }
  });

  test("un guest con comment no marca (403)", async () => {
    const taskId = world.work.tasks.portada.id;
    const { itemIds } = await addChecklist(db, taskId, ["Uno"]);
    await expect(
      updateChecklistItem(db, {
        actor: session(world.people.guestComment),
        taskId,
        itemId: itemIds[0]!,
        done: true,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
