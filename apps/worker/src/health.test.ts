// `/health` del worker (TRD §13, D18): 200 con la base alcanzable, 503 sin ella
// (health.503-when-db-down, parte del worker), sin cookie ni Origin. Y la fila 82 del plan de F0:
// un pool de una sola conexión se rechaza al arrancar, porque la entrega se atascaría.
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { connectDb, createLogger, OUTBOX_BATCH, QueueUnavailable } from "@foco/core";
import { createPgTestDb } from "../../../packages/core/test/pg";
import { APP_URL } from "../test/support";
import { MIN_POOL_SIZE, startWorker, type Worker, type WorkerOptions } from "./worker";

const log = createLogger({ service: "worker", level: "silent" });
const noQueue = () => Promise.reject(new Error("sin cola en este test"));

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let down: ReturnType<typeof connectDb>;
const started: Worker[] = [];
beforeAll(async () => {
  db = await createPgTestDb();
  const url = new URL(db.url);
  url.pathname = `/foco_no_existe_${crypto.randomUUID().replaceAll("-", "")}`;
  down = connectDb(url.toString(), { onIdleError: () => {} });
});
// Comparten base: uno que siga vivo se llevaría los eventos del caso siguiente.
afterEach(async () => {
  for (const worker of started.splice(0)) await worker.stop();
});
afterAll(async () => {
  await down.close();
  await db.close();
});

function start(target: WorkerOptions["db"], extra: Partial<WorkerOptions> = {}) {
  const worker = startWorker({
    db: target,
    auth: {} as Parameters<typeof startWorker>[0]["auth"],
    appUrl: APP_URL,
    wsPath: "/ws",
    port: 0,
    hostname: "127.0.0.1",
    log,
    listenUrl: null,
    sweepMs: 3_600_000,
    enqueue: noQueue,
    ...extra,
  });
  started.push(worker);
  return `http://127.0.0.1:${worker.port}/health`;
}

test("con la base arriba, 200 sin cookie ni Origin", async () => {
  const response = await fetch(start(db));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
  expect((await fetch(start(db), { method: "POST" })).status).toBe(405);
});

test("health.503-when-db-down: con la base caída, 503", async () => {
  const response = await fetch(start(down.db));
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ status: "error" });
});

test("fila 82: un pool de una sola conexión no arranca", async () => {
  const single = connectDb(db.url, { max: 1, onIdleError: () => {} });
  try {
    expect(() => start(single.db)).toThrow(`al menos ${MIN_POOL_SIZE} conexiones`);
  } finally {
    await single.close();
  }
});

test("ops.delivery-stall-detected: con la base arriba y la entrega parada, 503 que lo dice", async () => {
  const lines: string[] = [];
  const url = start(db, {
    sweepMs: 50,
    stallMs: 400,
    log: createLogger({ service: "worker", level: "error" }, { write: (l) => void lines.push(l) }),
  });
  const read = async () => {
    const response = await fetch(url);
    return [response.status, await response.json()];
  };
  const OK = [200, { status: "ok" }];
  const reaches = async (expected: unknown[]) => {
    const deadline = Date.now() + 5_000;
    while (!Bun.deepEquals(await read(), expected) && Date.now() < deadline) await Bun.sleep(20);
    expect(await read()).toEqual(expected);
  };
  // Sin nada que entregar no está parada, por mucho que pase.
  await Bun.sleep(800);
  expect(await read()).toEqual(OK);
  await db.transaction(async (tx) => {
    // El consumidor se queda esperando, sin ningún error.
    await tx.execute(sql`LOCK TABLE event_outbox IN ACCESS EXCLUSIVE MODE`);
    await reaches([503, { status: "error", delivery: "stalled" }]);
  });
  await reaches(OK);
  // Una línea por parada, no una por consulta.
  expect(lines.filter((line) => line.includes("la entrega está parada"))).toHaveLength(1);
});

/** Eventos sin destinatario; el trigger llena su outbox. */
const backlog = (count: number) =>
  db.execute(sql`
    INSERT INTO events (type, actor_client, payload)
    SELECT 'workspace.deleted', 'system',
           jsonb_build_object('workspaceId', gen_random_uuid(), 'key', 'DEL', 'memberIds', '[]'::jsonb)
    FROM generate_series(1, ${count})`);

test("ops.delivery-stall-detected: una pasada que avanza lote a lote no está parada", async () => {
  await backlog(OUTBOX_BATCH + 1);
  let calls = 0;
  let next = () => {};
  const secondBatch = new Promise<void>((resolve) => (next = resolve));
  let release = () => {};
  const checked = new Promise<void>((resolve) => (release = resolve));
  const status = async (url: string) => (await fetch(url)).status;
  const url: string = start(db, {
    stallMs: 1_000,
    enqueue: async () => {
      calls += 1;
      // El primer lote tarda más de lo que se tolera sin avanzar.
      if (calls === 1) while ((await status(url)) !== 503) await Bun.sleep(20);
      if (calls <= OUTBOX_BATCH) return;
      next();
      await checked;
    },
  });
  try {
    await secondBatch;
    expect(await status(url)).toBe(200);
  } finally {
    release();
  }
});

test("outbox.shared-failure-not-quarantined: con la cola caída, 503 hasta que vuelve, y sale lo pendiente", async () => {
  await db.execute(sql`DELETE FROM event_outbox`);
  await backlog(2);
  let up = false;
  const url = start(db, {
    sweepMs: 50,
    stallMs: 300,
    enqueue: () => (up ? Promise.resolve() : Promise.reject(new QueueUnavailable("cola caída"))),
  });
  const reaches = async (expected: number) => {
    const deadline = Date.now() + 5_000;
    while ((await fetch(url)).status !== expected && Date.now() < deadline) await Bun.sleep(20);
    const response = await fetch(url);
    expect(response.status).toBe(expected);
    return (await response.json()) as unknown;
  };
  expect(await reaches(503)).toEqual({ status: "error", delivery: "stalled" });
  const waiting = await db.execute(sql`SELECT attempts, retry_at FROM event_outbox`);
  expect(waiting.rows).toEqual([1, 2].map(() => ({ attempts: 0, retry_at: null })));
  up = true;
  expect(await reaches(200)).toEqual({ status: "ok" });
  expect((await db.execute(sql`SELECT 1 FROM event_outbox`)).rows).toEqual([]);
});

test("outbox.poison-event-quarantined: si la base falla al arrancar, lo apartado se prueba después", async () => {
  await db.execute(sql`DELETE FROM event_outbox`);
  await backlog(1);
  await db.execute(sql`UPDATE event_outbox SET attempts = 10, retry_at = 'infinity'`);
  let failed = 0;
  const flaky = new Proxy(db, {
    get(target, key, receiver) {
      if (key === "update" && failed === 0) {
        return () => {
          failed += 1;
          throw new Error("la base no responde");
        };
      }
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
  const left = async () => {
    const { rows } = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM event_outbox`,
    );
    return rows[0]!.n;
  };
  start(flaky, { sweepMs: 50, enqueue: () => Promise.resolve() });
  const deadline = Date.now() + 5_000;
  while ((await left()) > 0 && Date.now() < deadline) await Bun.sleep(20);
  expect(failed).toBe(1);
  expect(await left()).toBe(0);
});
