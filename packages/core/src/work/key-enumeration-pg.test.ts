// escalation.key-enumeration-no-leak contra Postgres real (TRD D49).
import { afterAll, beforeAll, test } from "bun:test";
import { checkKeyEnumeration, fillTasks } from "../../test/enumeration";
import { createWorld } from "../../test/fixtures/world";
import { createPgTestDb } from "../../test/pg";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let world: Awaited<ReturnType<typeof createWorld>>;
let existing: number[];
beforeAll(async () => {
  db = await createPgTestDb();
  world = await createWorld(db);
  const { portada, texto, boceto, anuncio, nomina } = world.work.tasks;
  existing = [portada, texto, boceto, anuncio, nomina].map((t) => t.number);
  existing.push(...(await fillTasks(db, world, 60)));
});
afterAll(async () => {
  await db.close();
});

for (const who of ["outsider", "guestComment"] as const) {
  test(`escalation.key-enumeration-no-leak en Postgres (${who})`, async () => {
    await checkKeyEnumeration(db, world, who, existing, 4);
  }, 120_000);
}
