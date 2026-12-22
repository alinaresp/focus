// escalation.key-enumeration-no-leak en PGlite; key-enumeration-pg.test.ts, en Postgres real.
import { afterAll, beforeAll, test } from "bun:test";
import { checkKeyEnumeration, fillTasks } from "../../test/enumeration";
import { createTestDb, type TestDb } from "../../test/db";
import { createWorld, type World } from "../../test/fixtures/world";

let db: TestDb;
let world: World;
let existing: number[];
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  const { portada, texto, boceto, anuncio, nomina } = world.work.tasks;
  existing = [portada, texto, boceto, anuncio, nomina].map((t) => t.number);
  existing.push(...(await fillTasks(db, world, 60)));
});
afterAll(() => db.close());

for (const who of ["outsider", "guestComment"] as const) {
  test(`escalation.key-enumeration-no-leak (${who}): respuestas idénticas y tiempos parecidos`, async () => {
    await checkKeyEnumeration(db, world, who, existing, 4);
  });
}
