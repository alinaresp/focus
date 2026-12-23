import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { passMinutes } from "../../../test/focus";
import { session } from "../../../test/invitations";
import { completeFocus } from "./complete";
import { overdueFocus } from "./overdue";
import { pauseFocus } from "./pause";
import { resumeFocus } from "./resume";
import { startFocus } from "./start";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

test("solo las que están en marcha y ya llegaron a cero, sin contar sus pausas", async () => {
  const { owner, admin, member, guestView } = world.people;
  const start = (userId: string) => startFocus(db, { actor: session(userId), kind: "focus" });
  // Pasada, con una pausa por medio.
  const { session: due } = await start(owner);
  await passMinutes(db, owner, 10);
  await pauseFocus(db, { actor: session(owner) });
  await passMinutes(db, owner, 30);
  await resumeFocus(db, { actor: session(owner) });
  // Sin la pausa ya habría pasado: aún le quedan 5 minutos.
  await start(admin);
  await passMinutes(db, admin, 10);
  await pauseFocus(db, { actor: session(admin) });
  await passMinutes(db, admin, 30);
  await resumeFocus(db, { actor: session(admin) });
  await passMinutes(db, admin, 10);
  // En pausa desde hace horas.
  await start(member);
  await pauseFocus(db, { actor: session(member) });
  await passMinutes(db, member, 300);
  await start(guestView);

  expect(await overdueFocus(db, undefined)).toEqual([]);
  await passMinutes(db, owner, 15);
  const found = await overdueFocus(db, undefined);
  expect(found).toEqual([{ sessionId: due!.id, generation: 2 }]);
  expect((await completeFocus(db, found[0]!)).completed).toBe(true);
  expect(await overdueFocus(db, undefined)).toEqual([]);
});
