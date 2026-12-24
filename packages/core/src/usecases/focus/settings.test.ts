import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { pomodoroSettings } from "../../db/schema/focus";
import { getFocusSettings } from "./settings";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

test("los iniciales sin cambios guardados y, si no, los de la cuenta y no los de otra", async () => {
  await db.insert(pomodoroSettings).values({ userId: world.people.owner, focusMinutes: 50 });
  expect(await getFocusSettings(db, { actor: session(world.people.member) })).toEqual({
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    longBreakEvery: 4,
    autoStartBreak: false,
    autoStartFocus: false,
    sound: true,
  });
  // Tocar lo devuelto no cambia los iniciales de nadie.
  const copy = await getFocusSettings(db, { actor: session(world.people.member) });
  copy.focusMinutes = 1;
  const again = await getFocusSettings(db, { actor: session(world.people.admin) });
  expect(again.focusMinutes).toBe(25);
  const mine = await getFocusSettings(db, { actor: session(world.people.owner) });
  expect(mine.focusMinutes).toBe(50);
  expect(mine).not.toHaveProperty("userId");
});
