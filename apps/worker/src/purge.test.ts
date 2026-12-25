// ops.expired-credentials-purged en el worker: al arrancar y cada cierto tiempo borra las sesiones
// caducadas y las verificaciones vencidas, sin tocar las vigentes.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { setUp, until } from "../test/support";

let s: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
  s = await setUp({ listen: false, purgeMs: 50 });
});
afterAll(() => s.tearDown());

const count = async (table: "session" | "verification") => {
  const { rows } = await s.db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)}`,
  );
  return rows[0]!.n;
};

test("ops.expired-credentials-purged: las borra solo, una pasada tras otra", async () => {
  const ana = await s.account("ana@foco.test");
  const live = await count("session");
  expect(live).toBeGreaterThan(0);
  for (let round = 0; round < 2; round += 1) {
    await s.db.execute(sql`INSERT INTO session (user_id, token, expires_at)
                           VALUES (${ana.id}, ${crypto.randomUUID()}, now() - interval '1 second')`);
    await s.db.execute(sql`INSERT INTO verification (identifier, value, expires_at)
                           VALUES ('reset-password:x', ${ana.id}, now() - interval '1 second')`);
    await until(async () => (await count("session")) === live);
    await until(async () => (await count("verification")) === 0);
  }
});
