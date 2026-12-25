// ops.expired-credentials-purged: lo caducado se borra solo y lo vigente no se toca. Que el worker lo
// haga cada hora, en `apps/worker/src/purge.test.ts`.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { createWorld } from "../../test/fixtures/world";
import { session, verification } from "../db/schema/auth";
import { purgeExpiredCredentials } from "./purge";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(() => db.close());

test("ops.expired-credentials-purged: borra las caducadas, por lotes, y deja las vigentes", async () => {
  const world = await createWorld(db);
  await db.delete(session);
  await db.delete(verification);
  const at = (minutes: number) => sql`now() + ${minutes}::int * interval '1 minute'`;
  const minutes = [-60 * 24 * 30, -60, -1, 5, 60 * 24 * 7];
  await db.insert(session).values(
    minutes.map((offset) => ({
      userId: world.people.member,
      token: `sesion${offset}`,
      expiresAt: at(offset),
    })),
  );
  await db.insert(verification).values(
    minutes.map((offset) => ({
      identifier: `reset-password:${offset}`,
      value: world.people.member,
      expiresAt: at(offset),
    })),
  );
  expect(await purgeExpiredCredentials(db, { batch: 2 })).toEqual({
    sessions: 3,
    verifications: 3,
  });
  const left = await db.select({ token: session.token }).from(session);
  expect(left.map((row) => row.token).toSorted()).toEqual(["sesion10080", "sesion5"]);
  expect(await db.$count(verification)).toBe(2);
  expect(await purgeExpiredCredentials(db)).toEqual({ sessions: 0, verifications: 0 });
});
