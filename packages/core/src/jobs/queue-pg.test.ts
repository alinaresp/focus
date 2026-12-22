// Cola de jobs contra pg-boss y Postgres reales (D29): `event.process` se encola dentro de una
// transacción (si se deshace, no hay job) y, con trabajo pendiente, se procesa sin esperar el
// sondeo de 1 s entre un job y el siguiente.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createPgTestDb } from "../../test/pg";
import { createLogger } from "../log";
import { createJobs, EVENT_PROCESS, type EventProcessData, type Jobs } from "./queue";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let jobs: Jobs;
beforeAll(async () => {
  db = await createPgTestDb();
  jobs = createJobs(db.url, { log: createLogger({ service: "worker", level: "silent" }) });
  await jobs.start();
});
afterAll(async () => {
  await jobs.stop();
  await db.close();
});

const queued = async () =>
  (
    (await db.execute(
      sql`SELECT count(*)::int AS n FROM pgboss.job WHERE name = ${EVENT_PROCESS}`,
    )) as unknown as { rows: { n: number }[] }
  ).rows[0]!.n;

test("un encolado dentro de una transacción deshecha no deja job", async () => {
  const before = await queued();
  await expect(
    db.transaction(async (tx) => {
      await jobs.enqueueEventProcess(tx, { id: crypto.randomUUID(), seq: 1 });
      throw new Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  expect(await queued()).toBe(before);
});

test("un lote pendiente se procesa sin esperar el sondeo entre jobs", async () => {
  const total = 30;
  await db.transaction(async (tx) => {
    for (let seq = 1; seq <= total; seq++) {
      await jobs.enqueueEventProcess(tx, { id: crypto.randomUUID(), seq });
    }
  });
  const seen: EventProcessData[] = [];
  const started = performance.now();
  await jobs.onEventProcess(async (data) => void seen.push(data));
  while (seen.length < total && performance.now() - started < 15_000) await Bun.sleep(50);
  expect(seen).toHaveLength(total);
  // A un job por segundo serían ~30 s.
  expect(performance.now() - started).toBeLessThan(10_000);
});
