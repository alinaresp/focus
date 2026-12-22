// `/health` del worker (TRD §13, D18): 200 con la base alcanzable, 503 sin ella
// (health.503-when-db-down, parte del worker), sin cookie ni Origin. Y la fila 82 del plan de F0:
// un pool de una sola conexión se rechaza al arrancar, porque la entrega se atascaría.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { connectDb, createLogger } from "@foco/core";
import { createPgTestDb } from "../../../packages/core/test/pg";
import { APP_URL } from "../test/support";
import { MIN_POOL_SIZE, startWorker, type Worker } from "./worker";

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
afterAll(async () => {
  for (const worker of started) await worker.stop();
  await down.close();
  await db.close();
});

function start(target: Parameters<typeof startWorker>[0]["db"]) {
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
