// La sesión que lee tRPC renueva sus cookies: cuando la cacheada falta o caducó, Better Auth la
// vuelve a emitir al leer la sesión de la base, y la respuesta de tRPC la lleva al navegador.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createLogger } from "@foco/core";
import { createTestAuth } from "../../core/test/auth";
import { createTestDb, type TestDb } from "../../core/test/db";
import { createApiCaller, createApiHandler } from "./handler";
import { type Services, sessionReaderFrom } from "./services";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

const name = (cookie: string) => cookie.split("=")[0] ?? "";

test("una respuesta de tRPC trae la cookie de sesión cacheada que Better Auth renovó", async () => {
  const t = createTestAuth(db, ["sara@foco.test"]);
  const cookies = await t.signedIn("sara@foco.test");
  // El navegador conserva solo la cookie de sesión: la cacheada caducó (maxAge 60 s).
  const sessionOnly = cookies.filter((cookie) => name(cookie).endsWith("session_token"));
  expect(sessionOnly).toHaveLength(1);

  const handler = createApiHandler({
    services: { db, appUrl: "http://foco.test", signupEmails: [] } as unknown as Services,
    readSession: sessionReaderFrom(t.auth),
    log: createLogger({ service: "web", level: "silent" }),
  });
  const response = await handler(
    new Request("http://foco.test/api/trpc/workspaces.list", {
      headers: { cookie: sessionOnly.join("; ") },
    }),
  );
  expect(response.status).toBe(200);
  const renewed = response.headers.getSetCookie().map((cookie) => name(cookie));
  expect(renewed.some((cookie) => cookie.endsWith("session_data"))).toBe(true);
});

test("sin sesión válida, la respuesta 401 no trae cookies de sesión nuevas", async () => {
  const t = createTestAuth(db, ["sara@foco.test"]);
  const handler = createApiHandler({
    services: { db, appUrl: "http://foco.test", signupEmails: [] } as unknown as Services,
    readSession: sessionReaderFrom(t.auth),
    log: createLogger({ service: "web", level: "silent" }),
  });
  const response = await handler(
    new Request("http://foco.test/api/trpc/workspaces.list", {
      headers: { cookie: "better-auth.session_token=falsa.firma" },
    }),
  );
  expect(response.status).toBe(401);
  const set = response.headers.getSetCookie();
  expect(set.every((cookie) => /max-age=0|expires=thu, 01 jan 1970/i.test(cookie))).toBe(true);
});

test("un lote de procedimientos lee la sesión una vez: una sola cookie renovada", async () => {
  const t = createTestAuth(db, ["tina@foco.test"]);
  const cookies = await t.signedIn("tina@foco.test");
  const sessionOnly = cookies.filter((cookie) => name(cookie).endsWith("session_token"));
  let reads = 0;
  const reader = sessionReaderFrom(t.auth);
  const handler = createApiHandler({
    services: { db, appUrl: "http://foco.test", signupEmails: [] } as unknown as Services,
    readSession: (headers, fresh, responseHeaders) => {
      reads += 1;
      return reader(headers, fresh, responseHeaders);
    },
    log: createLogger({ service: "web", level: "silent" }),
  });
  const input = encodeURIComponent(JSON.stringify({}));
  const response = await handler(
    new Request(
      `http://foco.test/api/trpc/workspaces.list,workspaces.list,workspaces.list?batch=1&input=${input}`,
      { headers: { cookie: sessionOnly.join("; ") } },
    ),
  );
  expect(response.status).toBe(200);
  expect(reads).toBe(1);
  const renewed = response.headers.getSetCookie().filter((c) => name(c).endsWith("session_data"));
  expect(renewed).toHaveLength(1);
});

test("pedir streaming responde 406 sin ejecutar nada; toda respuesta lleva no-store", async () => {
  const t = createTestAuth(db, ["uma@foco.test"]);
  const cookies = await t.signedIn("uma@foco.test");
  let reads = 0;
  const reader = sessionReaderFrom(t.auth);
  const handler = createApiHandler({
    services: { db, appUrl: "http://foco.test", signupEmails: [] } as unknown as Services,
    readSession: (headers, fresh, responseHeaders) => {
      reads += 1;
      return reader(headers, fresh, responseHeaders);
    },
    log: createLogger({ service: "web", level: "silent" }),
  });
  const input = encodeURIComponent(JSON.stringify({}));
  const url = `http://foco.test/api/trpc/workspaces.list,workspaces.list?batch=1&input=${input}`;
  for (const streaming of [
    { "trpc-accept": "application/jsonl" },
    { accept: "text/html, application/jsonl" },
  ]) {
    const response = await handler(
      new Request(url, { headers: { cookie: cookies.join("; "), ...streaming } }),
    );
    expect(response.status).toBe(406);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = (await response.json()) as { error: { code: number; message: string } };
    expect(body.error.code).toBe(-32600);
    expect(body.error.message).toBe("Los datos no son válidos.");
  }
  expect(reads).toBe(0);
  // Excluido con q=0, o sin pedirlo: JSON normal.
  for (const accept of ["application/json, application/jsonl;q=0", "application/json"]) {
    const response = await handler(
      new Request(url, { headers: { cookie: cookies.join("; "), accept } }),
    );
    expect(response.status).toBe(200);
  }
  reads = 0;
  const normal = await handler(new Request(url, { headers: { cookie: cookies.join("; ") } }));
  expect(normal.status).toBe(200);
  expect(normal.headers.get("cache-control")).toBe("private, no-store");
  const anonymous = await handler(new Request(url));
  expect(anonymous.status).toBe(401);
  expect(anonymous.headers.get("cache-control")).toBe("private, no-store");
});

test("una página del servidor no alarga la sesión: no podría entregar la cookie renovada", async () => {
  const t = createTestAuth(db, ["vito@foco.test"]);
  const cookies = await t.signedIn("vito@foco.test");
  const sessionOnly = cookies.filter((cookie) => name(cookie).endsWith("session_token"));
  // Una sesión a una hora de caducar: cualquier lectura que pueda renovarla, la renovaría.
  // La sesión de esa cookie (verificar abrió otra): el token va antes de la firma.
  const token = decodeURIComponent(sessionOnly[0]!.split(";")[0]!.split("=")[1]!).split(".")[0];
  const expiry = async () =>
    (
      await db.client.query<{ expires_at: string }>(
        "SELECT expires_at::text FROM session WHERE token = $1",
        [token],
      )
    ).rows[0]?.expires_at;
  await db.client.query(
    "UPDATE session SET expires_at = now() + interval '1 hour' WHERE token = $1",
    [token],
  );
  const before = await expiry();
  expect(before).toBeDefined();
  const api = createApiCaller({
    services: { db, appUrl: "http://foco.test", signupEmails: [] } as unknown as Services,
    readSession: sessionReaderFrom(t.auth),
    log: createLogger({ service: "web", level: "silent" }),
  })(new Headers({ cookie: sessionOnly.join("; ") }));
  expect(await api.workspaces.list()).toEqual([]);
  expect(await expiry()).toBe(before);
});
