// health.503-when-db-down y health.503-when-worker-down (TRD §13, D18), contra el Postgres de
// compose (D29): una base inexistente hace de base caída; un puerto sin nadie, de worker caído.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createPgTestDb } from "../test/pg";
import { connectDb } from "./db/connect";
import type { Db } from "./db/client";
import { checkHealth, pingDb } from "./health";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let down: ReturnType<typeof connectDb>;
let worker: ReturnType<typeof Bun.serve>;
let closedPort: number;
beforeAll(async () => {
  db = await createPgTestDb();
  const url = new URL(db.url);
  url.pathname = `/foco_no_existe_${crypto.randomUUID().replaceAll("-", "")}`;
  down = connectDb(url.toString(), { onIdleError: () => {} });
  worker = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => Response.json({ status: "ok" }),
  });
  // Un puerto que estuvo abierto y ya no: nadie escucha en él.
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  closedPort = probe.port!;
  await probe.stop(true);
});
afterAll(async () => {
  await worker.stop(true);
  await down.close();
  await db.close();
});

const workerUp = () => `http://127.0.0.1:${worker.port}`;
const workerDown = () => `http://127.0.0.1:${closedPort}`;

test("todo arriba: 200 en el agregado y en scope=self", async () => {
  expect(await checkHealth({ db, workerUrl: workerUp(), scope: "all" })).toEqual({
    status: 200,
    body: { status: "ok", db: "ok", worker: "ok" },
  });
  expect(await checkHealth({ db, workerUrl: workerUp(), scope: "self" })).toEqual({
    status: 200,
    body: { status: "ok", db: "ok" },
  });
});

test("health.503-when-db-down: 503 en el agregado y en scope=self", async () => {
  expect(await checkHealth({ db: down.db, workerUrl: workerUp(), scope: "all" })).toEqual({
    status: 503,
    body: { status: "error", db: "error", worker: "ok" },
  });
  expect(await checkHealth({ db: down.db, workerUrl: workerUp(), scope: "self" })).toEqual({
    status: 503,
    body: { status: "error", db: "error" },
  });
});

test("health.503-when-worker-down: 503 en el agregado; scope=self sigue en 200", async () => {
  expect(await checkHealth({ db, workerUrl: workerDown(), scope: "all" })).toEqual({
    status: 503,
    body: { status: "error", db: "ok", worker: "error" },
  });
  expect((await checkHealth({ db, workerUrl: workerDown(), scope: "self" })).status).toBe(200);
});

test("un worker que responde con error, otra cosa o no contesta a tiempo cuenta como caído", async () => {
  const failing = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (req) =>
      new URL(req.url).pathname === "/health"
        ? new Response("{}", { status: 503 })
        : new Response(null, { status: 404 }),
  });
  const generic = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response("<html>ok</html>"),
  });
  const hanging = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Promise<Response>(() => {}),
  });
  try {
    for (const target of [failing, generic, hanging]) {
      const report = await checkHealth({
        db,
        workerUrl: `http://127.0.0.1:${target.port}`,
        scope: "all",
        timeoutMs: 300,
      });
      expect(report.body.worker).toBe("error");
      expect(report.status).toBe(503);
    }
  } finally {
    await failing.stop(true);
    await generic.stop(true);
    await hanging.stop(true);
  }
});

test("con la base colgada, las sondas de un mismo plazo comparten una sola consulta", async () => {
  let calls = 0;
  const hung = {
    execute: () => {
      calls++;
      return new Promise(() => {});
    },
  } as unknown as Db;
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => pingDb(hung, 200)));
  expect(results).toEqual([false, false, false, false, false]);
  expect(calls).toBe(1);
  // Pasado el plazo, una sonda nueva: la base puede haberse recuperado con otra conexión.
  expect(await pingDb(hung, 200)).toBe(false);
  expect(calls).toBe(2);
});
