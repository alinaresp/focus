// Cupos de lo que se puede abusar por la API (TRD D19): la vista previa de una invitación, que
// contesta sin sesión, por IP; e invitar y reenviar, que mandan un email, por cuenta.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createLogger, createSessionLimiter, EMAIL_RATE_LIMIT } from "@foco/core";
import { Writable } from "node:stream";
import { createTestDb, type TestDb } from "../../core/test/db";
import { eventState } from "../../core/test/events";
import { createWorld, SPARE_RESOURCES, type World } from "../../core/test/fixtures/world";
import { type ApiHandlerOptions, createApiCaller, createApiHandler } from "./handler";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const quiet = new Writable({ write: (_chunk, _encoding, done) => done() });
let sent = 0;
let reads = 0;
const optionsWith = (extra: Partial<ApiHandlerOptions> = {}): ApiHandlerOptions => ({
  services: {
    db,
    appUrl: "http://foco.test",
    signupEmails: [],
    mailer: {
      invitation: async () => {
        sent += 1;
      },
      ownershipTransfer: async () => {},
    },
  },
  // Una sesión distinta en cada petición: el cupo de emails es de la cuenta, no de la sesión.
  readSession: async (headers) => {
    reads += 1;
    const userId = headers.get("x-test-user");
    return userId === null
      ? null
      : { sessionId: crypto.randomUUID(), userId, activeWorkspaceId: null };
  },
  log: createLogger({ service: "test", level: "silent" }, quiet),
  ...extra,
});

async function call(
  handler: ReturnType<typeof createApiHandler>,
  path: string,
  input: unknown,
  headers: Record<string, string>,
) {
  const get = path === "invitations.preview";
  const query = get ? `?input=${encodeURIComponent(JSON.stringify(input))}` : "";
  const response = await handler(
    new Request(`http://foco.test/api/trpc/${path}${query}`, {
      method: get ? "GET" : "POST",
      headers: { "content-type": "application/json", ...headers },
      ...(get ? {} : { body: JSON.stringify(input) }),
    }),
  );
  const body = (await response.json()) as {
    result?: { data: { invitationId?: string } };
    error?: { data: { retryAfterSeconds?: number } };
  };
  return { status: response.status, data: body.result?.data, error: body.error?.data };
}

describe("adv.invite.preview-rate-limit", () => {
  test("sin sesión, el cupo es por IP y corta antes de leer nada; en lote, también cuenta", async () => {
    const options = optionsWith({
      publicReads: createSessionLimiter({ points: 5, durationSeconds: 60 }),
    });
    const handler = createApiHandler(options);
    const input = { invitationId: world.invitations.outsiderToFoc };
    // La primera la escribe el cliente y cambia en cada petición: no le da otro cupo.
    const from = (ip: string) => ({ "x-forwarded-for": `${crypto.randomUUID()}, ${ip}` });
    for (let i = 0; i < 5; i += 1) {
      expect((await call(handler, "invitations.preview", input, from("203.0.113.7"))).status).toBe(
        200,
      );
    }
    const before = reads;
    const cut = await call(handler, "invitations.preview", input, from("203.0.113.7"));
    expect(cut.status).toBe(429);
    expect(cut.error?.retryAfterSeconds).toBeGreaterThan(0);
    expect(reads).toBe(before);
    // Otra IP tiene el suyo.
    expect((await call(handler, "invitations.preview", input, from("203.0.113.8"))).status).toBe(
      200,
    );
    // La página usa el mismo cupo que la API: entrar por ella no da otro.
    const page = createApiCaller(options)(new Headers(from("203.0.113.7")));
    await expect(page.invitations.preview(input)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });

    const paths = Array.from({ length: 8 }, () => "invitations.preview").join(",");
    const inputs = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i, input]));
    const batch = await handler(
      new Request(
        `http://foco.test/api/trpc/${paths}?batch=1&input=${encodeURIComponent(JSON.stringify(inputs))}`,
        { headers: from("203.0.113.9") },
      ),
    );
    const replies = (await batch.json()) as { result?: unknown }[];
    expect(replies.filter((reply) => reply.result !== undefined)).toHaveLength(5);
  });
});

describe("adv.invite.email-flood", () => {
  test("invitar y reenviar comparten el cupo de la cuenta, aunque cambie de sesión", async () => {
    const handler = createApiHandler(
      optionsWith({ emails: createSessionLimiter({ points: 4, durationSeconds: 60 }) }),
    );
    const as = (userId: string) => ({ "x-test-user": userId });
    const invite = (email: string, userId: string) =>
      call(
        handler,
        "invitations.create",
        { workspaceId: world.workspaces.foc, email, role: "member" },
        as(userId),
      );
    sent = 0;
    const first = await invite("a@foco.test", world.people.owner);
    expect(first.status).toBe(200);
    const resend = () =>
      call(
        handler,
        "invitations.resend",
        { workspaceId: world.workspaces.foc, invitationId: first.data!.invitationId },
        as(world.people.owner),
      );
    // Lo que no manda nada no gasta: ni una que no existe ni una cancelada.
    const workspaceId = world.workspaces.foc;
    const gone = await invite("fuera@foco.test", world.people.admin);
    const canceled = { workspaceId, invitationId: gone.data!.invitationId };
    await call(handler, "invitations.cancel", canceled, as(world.people.admin));
    for (const input of [canceled, { workspaceId, invitationId: crypto.randomUUID() }]) {
      for (let i = 0; i < 3; i += 1) {
        const refused = await call(handler, "invitations.resend", input, as(world.people.owner));
        expect(refused.status).toBe(404);
      }
    }
    // Solo cuenta lo de la cuenta del owner.
    sent = 1;
    for (let i = 0; i < 3; i += 1) expect((await resend()).status).toBe(200);
    expect(sent).toBe(4);
    const before = await eventState(db);
    expect((await resend()).status).toBe(429);
    expect((await invite("b@foco.test", world.people.owner)).status).toBe(429);
    expect(sent).toBe(4);
    expect(await eventState(db)).toEqual(before);
    // Compartir con quien ya es guest no manda email: ni gasta cupo ni se corta sin él.
    const grant = {
      resourceType: "project",
      resourceId: SPARE_RESOURCES.focProject,
      level: "view",
    };
    const shared = await call(
      handler,
      "invitations.create",
      {
        workspaceId: world.workspaces.foc,
        email: "guest_view@foco.test",
        role: "guest",
        grant,
      },
      as(world.people.owner),
    );
    expect(shared).toMatchObject({ status: 200, data: { outcome: "granted" } });
    expect(sent).toBe(4);
    // Otra cuenta tiene el suyo.
    expect((await invite("c@foco.test", world.people.admin)).status).toBe(200);
  });

  test("el cupo de serie deja invitar a un equipo y corta un bombardeo", () => {
    expect(EMAIL_RATE_LIMIT.points).toBeGreaterThanOrEqual(20);
    expect(EMAIL_RATE_LIMIT.points / EMAIL_RATE_LIMIT.durationSeconds).toBeLessThan(1 / 60);
  });
});
