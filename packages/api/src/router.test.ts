// El router por el adaptador HTTP real: sesión, permisos que vienen de `core`, la lista de personas
// según el rol (can.member-sees-handles-not-emails) y los errores sin detalles internos
// (api.errors-no-internals, casos de los routers de dominio).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createLogger } from "@foco/core";
import { Writable } from "node:stream";
import { createTestDb, type TestDb } from "../../core/test/db";
import { eventState } from "../../core/test/events";
import { createWorld, type World } from "../../core/test/fixtures/world";
import { isPublicError, PublicError } from "./errors";
import { createApiCaller, createApiHandler } from "./handler";
import type { ApiMailer, SessionReader } from "./services";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

interface Sent {
  kind: string;
  params: Record<string, unknown>;
}

interface Setup {
  readSession?: SessionReader;
  failMail?: boolean;
}

/** Sesión de test: la cabecera `x-test-user` dice quién llama. */
const headerSession: SessionReader = async (headers) => {
  const userId = headers.get("x-test-user");
  return userId === null ? null : { sessionId: NO_SESSION, userId, activeWorkspaceId: null };
};

/** Id de sesión que no existe en la base: lo que necesite una de verdad, la crea. */
const NO_SESSION = "0190a000-0000-7000-8000-00000000ffff";

async function call(
  path: string,
  options: {
    as?: string;
    input?: unknown;
    method?: "GET" | "POST";
    headers?: Record<string, string>;
  } & Setup = {},
) {
  const lines: string[] = [];
  const sent: Sent[] = [];
  const sink = new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    },
  });
  const record = (kind: string) => async (params: Record<string, unknown>) => {
    if (options.failMail === true) throw new Error(`smtp rechazó ${String(params["to"])}`);
    sent.push({ kind, params });
  };
  const mailer: ApiMailer = {
    invitation: record("invitation"),
    ownershipTransfer: record("ownership-transfer"),
  };
  const handler = createApiHandler({
    services: { db, appUrl: "http://foco.test", signupEmails: ["owner@foco.test"], mailer },
    readSession: options.readSession ?? headerSession,
    log: createLogger({ service: "test", level: "debug" }, sink),
  });
  const method = options.method ?? "POST";
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.as !== undefined) headers["x-test-user"] = options.as;
  Object.assign(headers, options.headers);
  const query =
    method === "GET" && options.input !== undefined
      ? `?input=${encodeURIComponent(JSON.stringify(options.input))}`
      : "";
  const response = await handler(
    new Request(`http://foco.test/api/trpc/${path}${query}`, {
      method,
      headers,
      ...(method === "POST" ? { body: JSON.stringify(options.input ?? null) } : {}),
    }),
  );
  const text = await response.text();
  const body = JSON.parse(text) as {
    result?: { data: unknown };
    error?: { message: string; data: Record<string, unknown> };
  };
  return { status: response.status, text, body, logs: lines.join(""), sent };
}

describe("can.member-sees-handles-not-emails (por API)", () => {
  test("un member recibe nombre, handle y avatar; nunca emails ni roles", async () => {
    const res = await call("people.list", {
      as: world.people.member,
      method: "GET",
      input: { workspaceId: world.workspaces.foc },
    });
    expect(res.status).toBe(200);
    expect(res.text).not.toContain("@foco.test");
    expect(res.text).not.toContain('"role"');
    expect(res.text).not.toContain("invitations");
    const data = res.body.result?.data as { view: string; people: Record<string, unknown>[] };
    expect(data.view).toBe("basic");
    expect(Object.keys(data.people[0]!).sort()).toEqual(["handle", "image", "name", "userId"]);
  });

  test("el admin recibe emails, roles e invitaciones; un guest, 403", async () => {
    const admin = await call("people.list", {
      as: world.people.admin,
      method: "GET",
      input: { workspaceId: world.workspaces.foc },
    });
    expect(admin.text).toContain("guest_view@foco.test");
    expect(admin.text).toContain("outsider@foco.test");
    const guest = await call("people.list", {
      as: world.people.guestView,
      method: "GET",
      input: { workspaceId: world.workspaces.foc },
    });
    expect(guest.status).toBe(403);
  });
});

describe("api.errors-no-internals (routers de dominio)", () => {
  test("sin sesión: 401 con mensaje fijo", async () => {
    const res = await call("workspaces.list", { method: "GET" });
    expect(res.status).toBe(401);
    expect(res.body.error?.message).toBe("Inicia sesión para continuar.");
  });

  test("si leer la sesión falla: 500 genérico con requestId, y el log lo tiene con ese id", async () => {
    const res = await call("workspaces.list", {
      method: "GET",
      readSession: async () => {
        throw new Error("connect ECONNREFUSED 10.0.0.5:5432 (base foco_prod)");
      },
    });
    expect(res.status).toBe(500);
    expect(res.text).not.toContain("ECONNREFUSED");
    const requestId = res.body.error?.data["requestId"];
    expect(typeof requestId).toBe("string");
    expect(res.logs).toContain(String(requestId));
    expect(res.logs).toContain("error interno en tRPC");
  });

  test("un id de workspace ajeno o mal formado: 404 sin detalles", async () => {
    for (const workspaceId of [world.workspaces.otr, "no-es-un-uuid' OR 1=1"]) {
      const res = await call("people.list", {
        as: world.people.member,
        method: "GET",
        input: { workspaceId },
      });
      expect(res.status).toBe(404);
      expect(res.text).not.toContain(world.workspaces.otr);
      expect(res.text).not.toContain("OR 1=1");
    }
  });

  test("entrada de más (campos extra o cadenas enormes): 400 sin citar valores", async () => {
    const res = await call("workspaces.rename", {
      as: world.people.owner,
      input: { workspaceId: world.workspaces.foc, name: "x".repeat(5000), extra: "<script>" },
    });
    expect(res.status).toBe(400);
    expect(res.text).not.toContain("xxxxx");
    expect(res.text).not.toContain("<script>");
    expect(res.logs).not.toContain("xxxxx");
  });
});

describe("invitaciones por la API", () => {
  test("invitar envía el email tras confirmar, con el enlace de la invitación", async () => {
    const res = await call("invitations.create", {
      as: world.people.admin,
      input: { workspaceId: world.workspaces.foc, email: "nueva@foco.test", role: "member" },
    });
    expect(res.status).toBe(200);
    const data = res.body.result?.data as { invitationId: string; emailSent: boolean };
    expect(data.emailSent).toBe(true);
    expect(res.sent).toEqual([
      {
        kind: "invitation",
        params: {
          to: "nueva@foco.test",
          inviterName: "admin",
          workspaceName: "Foco",
          access: { kind: "role", role: "member" },
          expiresInDays: 7,
          url: `http://foco.test/invitacion/${data.invitationId}`,
        },
      },
    ]);
  });

  test("si el email falla, la invitación queda y el log no lleva el destinatario", async () => {
    const res = await call("invitations.create", {
      as: world.people.admin,
      input: { workspaceId: world.workspaces.foc, email: "fallo@foco.test", role: "member" },
      failMail: true,
    });
    expect(res.status).toBe(200);
    expect((res.body.result?.data as { emailSent: boolean }).emailSent).toBe(false);
    expect(res.logs).toContain("no se pudo enviar el email");
    expect(res.logs).not.toContain("fallo@foco.test");
  });

  test("ver una invitación: sin sesión, sus datos; con otra cuenta, solo que es de otra", async () => {
    const input = { invitationId: world.invitations.outsiderToFoc };
    const anonymous = await call("invitations.preview", { method: "GET", input });
    expect(anonymous.status).toBe(200);
    expect(anonymous.body.result?.data).toMatchObject({
      state: "open",
      viewer: "anonymous",
      email: "outsider@foco.test",
    });
    const other = await call("invitations.preview", {
      method: "GET",
      as: world.people.member,
      input,
    });
    expect(other.body.result?.data).toEqual({ state: "otherAccount" });
    expect(other.text).not.toContain("outsider@foco.test");
    const invitee = await call("invitations.preview", {
      method: "GET",
      as: world.people.outsider,
      input,
    });
    expect(invitee.body.result?.data).toMatchObject({ state: "open", viewer: "invitee" });
  });

  test("aceptar por la API crea la membresía; otra cuenta recibe 403", async () => {
    const id = world.invitations.outsiderToFoc;
    const other = await call("invitations.accept", {
      as: world.people.member,
      input: { invitationId: id },
    });
    expect(other.status).toBe(403);
    const res = await call("invitations.accept", {
      as: world.people.outsider,
      input: { invitationId: id },
    });
    expect(res.status).toBe(200);
    expect(res.body.result?.data).toMatchObject({
      workspaceId: world.workspaces.foc,
      role: "member",
    });
  });
});

describe("workspace activo por la API (D38)", () => {
  test("session.setActive: a uno suyo, sí; ajeno, 404; con otro activo del visto, 409", async () => {
    const [row] = (
      (await db.client.query(
        `INSERT INTO session (user_id, token, expires_at, active_organization_id)
         VALUES ($1, $2, now() + interval '1 day', NULL) RETURNING id`,
        [world.people.member, crypto.randomUUID()],
      )) as { rows: { id: string }[] }
    ).rows;
    const readSession: SessionReader = async () => ({
      sessionId: row!.id,
      userId: world.people.member,
      activeWorkspaceId: null,
    });
    const set = (input: unknown) => call("session.setActive", { readSession, input });
    const foreign = await set({ workspaceId: world.workspaces.otr });
    expect(foreign.status).toBe(404);
    const stale = await set({ workspaceId: world.workspaces.foc, expected: world.workspaces.otr });
    expect(stale.status).toBe(409);
    expect(stale.body.error?.data).toMatchObject({ reason: "active_changed" });
    const ok = await set({ workspaceId: world.workspaces.foc, expected: null });
    expect(ok.status).toBe(200);
    expect(ok.body.result?.data).toEqual({ activeWorkspaceId: world.workspaces.foc });
    expect((await set({ workspaceId: "no-es-un-uuid" })).status).toBe(404);
  });
});

describe("workspaces por la API", () => {
  test("transferir la propiedad envía el email al nuevo owner", async () => {
    const res = await call("workspaces.transferOwnership", {
      as: world.people.owner,
      input: { workspaceId: world.workspaces.foc, toUserId: world.people.admin, confirmKey: "FOC" },
    });
    expect(res.status).toBe(200);
    expect(res.sent).toEqual([
      {
        kind: "ownership-transfer",
        params: {
          to: "admin@foco.test",
          name: "admin",
          previousOwnerName: "owner",
          workspaceName: "Foco",
          url: "http://foco.test/w/foco/ajustes/general",
        },
      },
    ]);
  });

  test("sugerir clave fuera de la lista permitida: 404", async () => {
    const res = await call("workspaces.suggestKey", {
      as: world.people.member,
      method: "GET",
      input: { name: "Foco" },
    });
    expect(res.status).toBe(404);
  });
});

describe("llamadas desde el servidor de la web", () => {
  const caller = (readSession: SessionReader) =>
    createApiCaller({
      services: {
        db,
        appUrl: "http://foco.test",
        signupEmails: [],
        mailer: { invitation: async () => {}, ownershipTransfer: async () => {} },
      },
      readSession,
      log: createLogger({ service: "test", level: "silent" }),
    });

  test("con la sesión de las cabeceras, leída una vez para varias llamadas", async () => {
    let reads = 0;
    const modes: boolean[] = [];
    const api = caller(async (headers, fresh) => {
      reads += 1;
      modes.push(fresh);
      return {
        sessionId: NO_SESSION,
        userId: headers.get("x-test-user")!,
        activeWorkspaceId: world.workspaces.foc,
      };
    })(new Headers({ "x-test-user": world.people.member }));
    expect(await api.workspaces.home()).toMatchObject({ to: "workspace", activate: false });
    expect(await api.workspaces.canCreate()).toEqual({ allowed: false });
    // El inicio lee de la base, y esa lectura sirve también a la que acepta la cacheada.
    expect(reads).toBe(1);
    expect(modes).toEqual([true]);
  });

  test("sin sesión o sin acceso: el mismo error público que por HTTP", async () => {
    const api = caller(headerSession);
    const anonymous = await api(new Headers())
      .workspaces.home()
      .catch((error: unknown) => error);
    expect(anonymous).toBeInstanceOf(PublicError);
    expect((anonymous as PublicError).code).toBe("UNAUTHORIZED");
    const hidden = await api(new Headers({ "x-test-user": world.people.member }))
      .people.list({ workspaceId: world.workspaces.otr })
      .catch((error: unknown) => error);
    expect((hidden as PublicError).code).toBe("NOT_FOUND");
  });

  test("se reconoce un error público aunque venga de otra copia del módulo (otro bundle)", () => {
    const fromOtherBundle = Object.assign(new Error("Inicia sesión para continuar."), {
      code: "UNAUTHORIZED",
      [Symbol.for("foco.api.public-error")]: true,
    });
    expect(fromOtherBundle instanceof PublicError).toBe(false);
    expect(isPublicError(fromOtherBundle)).toBe(true);
    expect(isPublicError(new Error("otro"))).toBe(false);
    expect(isPublicError(null)).toBe(false);
  });
});

describe("api.mutation-same-origin", () => {
  // Cada caso con su nombre: el orden de los tests no cambia lo que ve un rechazo.
  const rename = (headers: Record<string, string>, name = "Renombrado desde fuera") =>
    call("workspaces.rename", {
      as: world.people.owner,
      input: { workspaceId: world.workspaces.foc, name },
      headers,
    });

  test.each([
    ["otro origen", { origin: "https://evil.example", cookie: "s=1" }],
    [
      "un origen que empieza como el de la web",
      { origin: "http://foco.test.evil.example", cookie: "s=1" },
    ],
    ["Origin null", { origin: "null", cookie: "s=1" }],
    // Mismo sitio que la web: las cookies SameSite=Lax sí viajan desde aquí.
    ["un subdominio hermano", { origin: "http://otra.foco.test", cookie: "s=1" }],
    ["cookie sin Origin", { cookie: "s=1" }],
  ])("una mutación con %s: 403 sin ejecutarse", async (_case, headers) => {
    const names = async () =>
      (await call("workspaces.list", { as: world.people.owner, method: "GET" })).text;
    const before = await names();
    const eventsBefore = await eventState(db);
    const res = await rename(headers);
    expect(res.status).toBe(403);
    expect(res.body.error?.data["code"]).toBe("FORBIDDEN");
    expect(await names()).toBe(before);
    expect(await eventState(db)).toEqual(eventsBefore);
    expect(before).not.toContain("Renombrado desde fuera");
  });

  test("sin cookie (un token, F2) no se exige el Origin de la web", async () => {
    const res = await rename({ origin: "https://otra.example" }, "Renombrado con token");
    expect(res.status).toBe(200);
    // Vuelve a su nombre: otros tests de este archivo esperan «Foco».
    expect((await rename({}, "Foco")).status).toBe(200);
  });

  test("desde la web (su Origin, con cookie) sí", async () => {
    const res = await rename(
      { origin: "http://foco.test", cookie: "s=1" },
      "Renombrado desde la web",
    );
    expect(res.status).toBe(200);
    expect((await rename({}, "Foco")).status).toBe(200);
  });

  test("una consulta (GET) de otro origen no se bloquea aquí: no cambia nada y CORS no deja leerla", async () => {
    const res = await call("workspaces.list", {
      as: world.people.owner,
      method: "GET",
      headers: { origin: "https://evil.example", cookie: "s=1" },
    });
    expect(res.status).toBe(200);
  });
});
