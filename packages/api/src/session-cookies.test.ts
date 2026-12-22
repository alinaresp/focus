// La sesión que lee tRPC renueva sus cookies: cuando la cacheada falta o caducó, Better Auth la
// vuelve a emitir al leer la sesión de la base, y la respuesta de tRPC la lleva al navegador.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createLogger, createSessionLimiter, createWorkspace, RateLimited } from "@foco/core";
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
    readSession: sessionReaderFrom(t.auth, db),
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
    readSession: sessionReaderFrom(t.auth, db),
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
  const reader = sessionReaderFrom(t.auth, db);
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
  const reader = sessionReaderFrom(t.auth, db);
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
    readSession: sessionReaderFrom(t.auth, db),
    log: createLogger({ service: "web", level: "silent" }),
  })(new Headers({ cookie: sessionOnly.join("; ") }));
  expect(await api.workspaces.list()).toEqual([]);
  expect(await expiry()).toBe(before);
});

test("respuestas fuera de orden: con la cookie cacheada antigua, el activo es el de la base (D38)", async () => {
  const email = "wade@foco.test";
  const t = createTestAuth(db, [email]);
  // La cookie de sesión y la cacheada de cuando aún no había activo (como una respuesta antigua
  // que llega después del cambio y el navegador guarda).
  const stale = await t.signedIn(email);
  expect(stale.some((cookie) => name(cookie).endsWith("session_data"))).toBe(true);
  const { rows } = await db.client.query<{ id: string }>(`SELECT id FROM "user" WHERE email = $1`, [
    email,
  ]);
  const userId = rows[0]!.id;
  const actor = { via: "session" as const, userId, activeWorkspaceId: null };
  const alfa = await createWorkspace(db, {
    actor,
    signupEmails: [email],
    name: "Alfa",
    key: "ALF",
  });
  const zeta = await createWorkspace(db, {
    actor,
    signupEmails: [email],
    name: "Zeta",
    key: "ZET",
  });

  const services = { db, appUrl: "http://foco.test", signupEmails: [email] } as unknown as Services;
  const handler = createApiHandler({
    services,
    readSession: sessionReaderFrom(t.auth, db),
    log: createLogger({ service: "web", level: "silent" }),
  });
  const cookie = stale.map((c) => c.split(";")[0]).join("; ");
  const setActive = await handler(
    new Request("http://foco.test/api/trpc/session.setActive", {
      method: "POST",
      // Como el navegador desde la web (api.mutation-same-origin).
      headers: { cookie, "content-type": "application/json", origin: "http://foco.test" },
      body: JSON.stringify({ workspaceId: zeta.workspaceId }),
    }),
  );
  expect(setActive.status).toBe(200);

  // Con la cacheada antigua (activo vacío), el inicio ve Zeta y no pide activar Alfa.
  const home = await handler(
    new Request("http://foco.test/api/trpc/workspaces.home", { headers: { cookie } }),
  );
  const body = (await home.json()) as { result: { data: { workspace: { workspaceId: string } } } };
  expect(body.result.data).toMatchObject({
    to: "workspace",
    workspace: { workspaceId: zeta.workspaceId },
    activate: false,
    seenActive: zeta.workspaceId,
  });
  // Los ajustes (lectura) también: el activo visto es Zeta, no el de la cookie.
  const api = createApiCaller({
    services,
    readSession: sessionReaderFrom(t.auth, db),
    log: createLogger({ service: "web", level: "silent" }),
  })(new Headers({ cookie }));
  expect((await api.workspaces.settings({ slug: "alfa" })).seenActive).toBe(zeta.workspaceId);
  expect(alfa.workspaceId).not.toBe(zeta.workspaceId);
  // Y la lectura desde la cookie cacheada (la de toda lectura, `sessionProcedure`): la cookie
  // dice «sin activo», la base dice Zeta; vale la base.
  const cached = await sessionReaderFrom(t.auth, db)(new Headers({ cookie }), false, null);
  expect(cached?.activeWorkspaceId).toBe(zeta.workspaceId);
});

test("api.rate-limit-per-session: agotado el cupo, la sesión se rechaza antes de leer el activo", async () => {
  const t = createTestAuth(db, ["rita@foco.test"]);
  const cookie = (await t.signedIn("rita@foco.test")).join("; ");
  const limiter = createSessionLimiter({ points: 2, durationSeconds: 60 });
  const reader = sessionReaderFrom(t.auth, db, limiter);
  const first = await reader(new Headers({ cookie }), false, null);
  expect(first).not.toBeNull();
  await limiter.consume(first!.sessionId);
  await limiter.consume(first!.sessionId);
  await expect(reader(new Headers({ cookie }), false, null)).rejects.toBeInstanceOf(RateLimited);
});
