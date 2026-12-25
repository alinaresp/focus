// logs.redact-secrets en el alta de un token: ni su valor ni su hash llegan al log, tampoco cuando la
// base rechaza la inserción y el error lleva los parámetros de la consulta. Y ningún otro
// procedimiento devuelve el valor.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createLogger } from "@foco/core";
import { createHash } from "node:crypto";
import { createTestDb, type TestDb } from "../../core/test/db";
import { createWorld, type World } from "../../core/test/fixtures/world";
import { openSession } from "../../core/test/tokens";
import { createApiHandler } from "./handler";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

test("crear un token, bien o mal, no deja rastro de su valor", async () => {
  const lines: string[] = [];
  const sessionId = await openSession(db, world.people.owner);
  const handler = createApiHandler({
    services: {
      db,
      appUrl: "http://foco.test",
      signupEmails: [],
      mailer: { invitation: async () => {}, ownershipTransfer: async () => {} },
    },
    readSession: async () => ({
      sessionId,
      userId: world.people.owner,
      activeWorkspaceId: null,
    }),
    log: createLogger(
      { service: "web", level: "debug" },
      { write: (line: string) => lines.push(line) },
    ),
  });
  const send = (path: string, input?: unknown) =>
    handler(
      new Request(`http://foco.test/api/trpc/${path}`, {
        method: input === undefined ? "GET" : "POST",
        headers: { "content-type": "application/json", origin: "http://foco.test" },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      }),
    );
  const fields = { name: "Portátil", scopes: ["read"], expiresInDays: 90 };

  const created = await send("tokens.create", fields);
  expect(created.status).toBe(200);
  const body = (await created.json()) as { result: { data: { value: string } } };
  const { value } = body.result.data;
  expect(value).toMatch(/^foco_pat_[\w-]{43}$/);
  const hash = createHash("sha256").update(value).digest("hex");
  const listed = await (await send("tokens.list")).text();
  expect(listed).toContain("Portátil");
  expect(listed).not.toContain(value);
  expect(listed).not.toContain(hash);

  // La base rechaza el alta: el error de Drizzle lleva los parámetros, con el hash entre ellos.
  await db.execute("ALTER TABLE api_tokens ADD CONSTRAINT nunca CHECK (name <> 'Roto')");
  const failed = await send("tokens.create", { ...fields, name: "Roto" });
  expect(failed.status).toBe(500);
  const text = await failed.text();
  const out = lines.join("");
  expect(out).toContain("error interno en tRPC");
  for (const where of [text, out]) {
    expect(where).not.toContain("foco_pat_");
    expect(where).not.toContain(hash);
    expect(where).not.toMatch(/[0-9a-f]{64}/);
  }
});
