// Cola de jobs contra pg-boss y Postgres reales (D29): `event.process` se encola dentro de una
// transacción (si se deshace, no hay job) y, con trabajo pendiente, se procesa sin esperar el
// sondeo de 1 s entre un job y el siguiente.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { PgBoss } from "pg-boss";
import { createPgTestDb } from "../../test/pg";
import { createLogger } from "../log";
import {
  createJobs,
  EVENT_PROCESS,
  type EventProcessData,
  type Jobs,
  type QueuedEvent,
} from "./queue";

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

const archived = (seq: number): QueuedEvent => ({
  id: crypto.randomUUID(),
  seq,
  type: "project.archived",
  payload: {},
});

test("un encolado dentro de una transacción deshecha no deja job", async () => {
  const before = await queued();
  await expect(
    db.transaction(async (tx) => {
      await jobs.enqueueEvent(tx, archived(1));
      throw new Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  expect(await queued()).toBe(before);
});

test("un lote pendiente se procesa sin esperar el sondeo entre jobs", async () => {
  const total = 30;
  await db.transaction(async (tx) => {
    for (let seq = 1; seq <= total; seq++) {
      await jobs.enqueueEvent(tx, archived(seq));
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

describe("jobs.failure-logged", () => {
  test("un job que falla queda en el log, sin el mensaje del error, y se reintenta con espera", async () => {
    const own = await createPgTestDb();
    const lines: string[] = [];
    // Una base anterior, con la cola creada sin espera entre reintentos.
    const old = new PgBoss({ connectionString: own.url, max: 1 });
    await old.start();
    await old.createQueue(EVENT_PROCESS);
    await old.stop({ graceful: true });
    const mine = createJobs(own.url, {
      log: createLogger({ service: "worker", level: "info" }, { write: (l) => void lines.push(l) }),
    });
    await mine.start();
    try {
      const event = archived(1);
      await own.transaction((tx) => mine.enqueueEvent(tx, event));
      const calls: number[] = [];
      await mine.onEventProcess(async () => {
        calls.push(performance.now());
        if (calls.length === 1) throw new Error("dato privado");
      });
      const deadline = performance.now() + 20_000;
      while (calls.length < 2 && performance.now() < deadline) await Bun.sleep(50);
      expect(calls).toHaveLength(2);
      expect(calls[1]! - calls[0]!).toBeGreaterThan(900);
      const failed = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(failed).toHaveLength(1);
      expect(failed[0]).toMatchObject({
        queue: EVENT_PROCESS,
        jobId: expect.any(String),
        attempt: 1,
        last: false,
        msg: "job fallido",
      });
      expect(lines.join("")).not.toContain("dato privado");
    } finally {
      await mine.stop();
      await own.close();
    }
  });
});

// H9 (TRD §16): con la misma `singletonKey`, pg-boss nunca reemplaza un job por otro. Por eso cada
// tramo de una sesión de foco tiene su propio job con la generación de su temporizador (TRD §11).
describe("H9: singletonKey no reemplaza", () => {
  const key = { singletonKey: "sesion-1" };
  const soon = "2100-01-01T00:00:00Z";
  const later = "2100-01-01T00:20:00Z";
  let boss: PgBoss;
  beforeAll(async () => {
    boss = new PgBoss({ connectionString: db.url, max: 2 });
    await boss.start();
  });
  afterAll(() => boss.stop({ graceful: false }));

  const kept = async (queue: string) =>
    (
      (await db.execute(
        sql`SELECT data->>'n' AS n, start_after::text AS at FROM pgboss.job WHERE name = ${queue} ORDER BY n`,
      )) as unknown as { rows: { n: string; at: string }[] }
    ).rows.map((row) => [row.n, Temporal.Instant.from(row.at).toString()]);

  test("en una cola corta, el segundo se descarta y queda la hora del primero", async () => {
    await boss.createQueue("h9.corta", { policy: "short" });
    expect(await boss.send("h9.corta", { n: 1 }, { ...key, startAfter: soon })).not.toBeNull();
    expect(await boss.send("h9.corta", { n: 2 }, { ...key, startAfter: later })).toBeNull();
    expect(await kept("h9.corta")).toEqual([["1", soon]]);
  });

  test("en una cola normal, la clave sola no une nada: quedan los dos", async () => {
    await boss.createQueue("h9.normal");
    await boss.send("h9.normal", { n: 1 }, { ...key, startAfter: soon });
    await boss.send("h9.normal", { n: 2 }, { ...key, startAfter: later });
    expect(await kept("h9.normal")).toEqual([
      ["1", soon],
      ["2", later],
    ]);
  });
});
