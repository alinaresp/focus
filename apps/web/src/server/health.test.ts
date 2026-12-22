// health.503-when-db-down y health.503-when-worker-down por HTTP (TRD §13, D18), con la respuesta
// que sirve la ruta `/api/health`, contra el Postgres de compose (D29): una base inexistente hace de
// base caída; un puerto sin nadie, de worker caído.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { connectDb } from "@foco/core";
import { createPgTestDb } from "../../../../packages/core/test/pg";
import { healthResponse } from "./health";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let down: ReturnType<typeof connectDb>;
let worker: ReturnType<typeof Bun.serve>;
let workerDown: string;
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
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  workerDown = `http://127.0.0.1:${probe.port}`;
  await probe.stop(true);
});
afterAll(async () => {
  await worker.stop(true);
  await down.close();
  await db.close();
});

const get = (query: string) => new Request(`http://foco.test/api/health${query}`);
const workerUp = () => `http://127.0.0.1:${worker.port}`;

test("todo arriba: 200 en el agregado y en scope=self, sin caché", async () => {
  const all = await healthResponse(get(""), { db, workerUrl: workerUp() });
  expect(all.status).toBe(200);
  expect(all.headers.get("cache-control")).toBe("no-store");
  expect(await all.json()).toEqual({ status: "ok", db: "ok", worker: "ok" });
  const self = await healthResponse(get("?scope=self"), { db, workerUrl: workerUp() });
  expect(self.status).toBe(200);
  expect(await self.json()).toEqual({ status: "ok", db: "ok" });
});

test("health.503-when-db-down: 503 en el agregado y en scope=self", async () => {
  for (const query of ["", "?scope=self"]) {
    const response = await healthResponse(get(query), { db: down.db, workerUrl: workerUp() });
    expect(response.status).toBe(503);
  }
});

test("health.503-when-worker-down: 503 en el agregado; scope=self sigue en 200", async () => {
  const all = await healthResponse(get(""), { db, workerUrl: workerDown });
  expect(all.status).toBe(503);
  expect(await all.json()).toEqual({ status: "error", db: "ok", worker: "error" });
  const self = await healthResponse(get("?scope=self"), { db, workerUrl: workerDown });
  expect(self.status).toBe(200);
});
