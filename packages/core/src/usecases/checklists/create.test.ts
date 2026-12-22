import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { checklists } from "../../db/schema/work";
import { Conflict, Forbidden, Invalid } from "../../errors";
import { createChecklist } from "./create";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("crear checklist", () => {
  test("al final de las de la tarea; hasta 20", async () => {
    const taskId = world.work.tasks.texto.id;
    const actor = session(world.people.member);
    await expectEmits(db, createChecklist, { actor, taskId, name: "Una" }, ["checklist.created"]);
    for (let i = 2; i <= 20; i++) await createChecklist(db, { actor, taskId, name: `Lista ${i}` });
    const rows = await db
      .select({ title: checklists.title })
      .from(checklists)
      .where(eq(checklists.taskId, taskId))
      .orderBy(checklists.position);
    expect(rows[0]?.title).toBe("Una");
    expect(rows.at(-1)?.title).toBe("Lista 20");
    await expect(createChecklist(db, { actor, taskId, name: "Sobra" })).rejects.toBeInstanceOf(
      Conflict,
    );
  });

  test("un guest con comment no crea (403); un nombre vacío es Invalid", async () => {
    const taskId = world.work.tasks.portada.id;
    await expect(
      createChecklist(db, { actor: session(world.people.guestComment), taskId, name: "X" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      createChecklist(db, { actor: session(world.people.member), taskId, name: " " }),
    ).rejects.toBeInstanceOf(Invalid);
  });
});
