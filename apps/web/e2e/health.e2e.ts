// Salud de la web contra `next start` (TRD §13, D18): con la base y el worker arriba, el agregado y
// `scope=self` dan 200; el servidor de producción no tiene worker, así que su agregado da 503 y
// `scope=self` sigue en 200 (health.503-when-worker-down). La base caída, en `server/health.test.ts`.
import { expect, test } from "@playwright/test";
import { PRODUCTION_URL, WEB_URL } from "./support/env";

test("GET /api/health y ?scope=self dan 200 con todo arriba", async ({ request }) => {
  const all = await request.get(`${WEB_URL}/api/health`);
  expect(all.status()).toBe(200);
  expect(await all.json()).toEqual({ status: "ok", db: "ok", worker: "ok" });
  expect(all.headers()["cache-control"]).toContain("no-store");
  const self = await request.get(`${WEB_URL}/api/health?scope=self`);
  expect(self.status()).toBe(200);
  expect(await self.json()).toEqual({ status: "ok", db: "ok" });
});

test("health.503-when-worker-down: sin worker, el agregado da 503 y scope=self 200", async ({
  request,
}) => {
  const all = await request.get(`${PRODUCTION_URL}/api/health`);
  expect(all.status()).toBe(503);
  expect(await all.json()).toEqual({ status: "error", db: "ok", worker: "error" });
  const self = await request.get(`${PRODUCTION_URL}/api/health?scope=self`);
  expect(self.status()).toBe(200);
});
