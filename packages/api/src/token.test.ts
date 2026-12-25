// La API con un token personal (F2-T07, TRD §9): cabeceras, scopes antes que membresía, workspace por
// su clave y límites, por el manejador HTTP real.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createLogger, createSessionLimiter, revokeToken, type Scope } from "@foco/core";
import { Writable } from "node:stream";
import { createTestDb, type TestDb } from "../../core/test/db";
import { createWorld, SPARE_RESOURCES, type World } from "../../core/test/fixtures/world";
import { newAccount, session } from "../../core/test/invitations";
import { issueToken } from "../../core/test/tokens";
import { events } from "../../core/src/db/schema/events";
import { member } from "../../core/src/db/schema/auth";
import { projects } from "../../core/src/db/schema/work";
import { type ApiHandlerOptions, createApiHandler } from "./handler";
import { appRouter } from "./router";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const ALL: Scope[] = ["read", "write", "pomodoro"];
const issue = async (userId: string, scopes: Scope[] = ALL) =>
  (
    await issueToken(db, {
      actor: session(userId),
      name: "CLI",
      scopes,
      expiresInDays: null,
    })
  ).value;

const quiet = new Writable({ write: (_chunk, _encoding, done) => done() });
const handlerWith = (extra: Partial<ApiHandlerOptions> = {}) =>
  createApiHandler({
    services: {
      db,
      appUrl: "http://foco.test",
      signupEmails: ["owner@foco.test"],
      mailer: { invitation: async () => {}, ownershipTransfer: async () => {} },
    },
    // La cookie del navegador del owner, en toda petición: con `Authorization`, no cuenta.
    readSession: async () => ({
      sessionId: world.people.owner,
      userId: world.people.owner,
      activeWorkspaceId: null,
    }),
    log: createLogger({ service: "test", level: "silent" }, quiet),
    ...extra,
  });

async function call(
  path: string,
  input: unknown,
  headers: Record<string, string>,
  handler = handlerWith(),
) {
  const type = (appRouter._def.procedures as unknown as Record<string, { _def: { type: string } }>)[
    path
  ]!._def.type;
  const query =
    type === "query" && input !== undefined
      ? `?input=${encodeURIComponent(JSON.stringify(input))}`
      : "";
  const response = await handler(
    new Request(`http://foco.test/api/trpc/${path}${query}`, {
      method: type === "query" ? "GET" : "POST",
      headers: { "content-type": "application/json", ...headers },
      ...(type === "query" ? {} : { body: JSON.stringify(input ?? null) }),
    }),
  );
  const text = await response.text();
  const body = JSON.parse(text) as {
    result?: { data: unknown };
    error?: { data: { code: string; reason?: string } };
  };
  return {
    status: response.status,
    text,
    data: body.result?.data,
    reason: body.error?.data.reason,
  };
}
const cli = (value: string, extra: Record<string, string> = {}) => ({
  authorization: `Bearer ${value}`,
  "x-foco-client": "cli",
  ...extra,
});
const eventCount = async () => (await db.select({ id: events.id }).from(events)).length;

describe("quién es", () => {
  test("un token vale por su cuenta, aunque la petición traiga además la cookie de otra", async () => {
    const value = await issue(world.people.outsider);
    const mine = await call("workspaces.list", undefined, cli(value));
    expect(mine.status).toBe(200);
    expect((mine.data as { key: string }[]).map((row) => row.key)).not.toContain("FOC");
  });

  test("adv.token.malformed-header: 401 sin detalles, y nunca vale la cookie en su lugar", async () => {
    const value = await issue(world.people.member);
    for (const authorization of [
      "",
      "Bearer",
      value,
      `Basic ${value}`,
      `Bearer ${value}, Bearer ${value}`,
      `Bearer ${value}x`,
      `Bearer foco_pat_${"A".repeat(43)}`,
    ]) {
      const res = await call("workspaces.list", undefined, {
        authorization,
        "x-foco-client": "cli",
      });
      expect([res.status, res.reason]).toEqual([401, "token_invalid"]);
      expect(res.text).not.toContain(value);
      expect(res.text).not.toContain(" at ");
    }
  });

  test("tampoco vale la cookie donde se admite a cualquiera: la vista de una invitación", async () => {
    let read = 0;
    const handler = handlerWith({
      readSession: async () => {
        read += 1;
        return null;
      },
    });
    const input = { invitationId: crypto.randomUUID() };
    const value = await issue(world.people.outsider);
    for (const headers of [cli(value), { authorization: "Bearer nada" }]) {
      await call("invitations.preview", input, headers, handler);
    }
    expect(read).toBe(0);
    await call("invitations.preview", input, {}, handler);
    expect(read).toBe(1);
  });

  test("adv.token.revoked-reuse: revocado, la siguiente petición da 401", async () => {
    const actor = session(world.people.member);
    const { token, value } = await issueToken(db, {
      actor,
      name: "CLI",
      scopes: ["read"],
      expiresInDays: 1,
    });
    expect((await call("workspaces.list", undefined, cli(value))).status).toBe(200);
    await revokeToken(db, { actor, tokenId: token.tokenId });
    expect((await call("workspaces.list", undefined, cli(value))).status).toBe(401);
  });

  test("adv.token.actor-client-spoof: solo `cli` o `mcp`; la etiqueta queda en una línea corta", async () => {
    const value = await issue(world.people.member);
    const before = await eventCount();
    const input = { workspaceId: world.workspaces.foc, name: "Suplantado" };
    for (const client of ["system", "automation", "web", "CLI", "", "cli, mcp"]) {
      const res = await call("projects.create", input, cli(value, { "x-foco-client": client }));
      expect([res.status, res.reason]).toEqual([400, "client_invalid"]);
    }
    const missing = await call("projects.create", input, { authorization: `Bearer ${value}` });
    expect(missing.status).toBe(400);
    expect(await eventCount()).toBe(before);

    const label = `Claude\u0085\u00ad   Code\u009b31m${"x".repeat(10_000)}`;
    const made = await call(
      "projects.create",
      input,
      cli(value, { "x-foco-client": "mcp", "x-foco-client-label": label }),
    );
    expect(made.status).toBe(200);
    const event = (await db.select().from(events)).toSorted((a, b) => b.seq - a.seq)[0];
    expect(event).toMatchObject({ actorClient: "mcp", actorId: world.people.member });
    expect(event!.tokenId).not.toBeNull();
    expect(event!.clientLabel).toBe(`Claude Code31m${"x".repeat(26)}`);
  });
});

describe("workspace por cabecera", () => {
  test("idor.workspace-header-not-member: ajeno, inexistente o mal escrito, no existe", async () => {
    const value = await issue(world.people.member);
    for (const key of ["OTR", "ZZZZ", "", "FOC'--", "x".repeat(5_000)]) {
      const res = await call("workspaces.list", undefined, cli(value, { "x-foco-workspace": key }));
      expect(res.status).toBe(404);
    }
    for (const key of ["FOC", "foc"]) {
      const res = await call("workspaces.list", undefined, cli(value, { "x-foco-workspace": key }));
      expect(res.status).toBe(200);
    }
  });

  test("los scopes van antes que la membresía: sin el scope, 403 sea cual sea el workspace", async () => {
    const value = await issue(world.people.member, ["pomodoro"]);
    for (const key of ["FOC", "OTR", "ZZZZ"]) {
      const res = await call("workspaces.list", undefined, cli(value, { "x-foco-workspace": key }));
      expect([res.status, res.reason]).toEqual([403, "scope_missing"]);
    }
  });

  test("se crea y se lista en el workspace de la cabecera: otro en la entrada es un error", async () => {
    const value = await issue(world.people.member);
    const headers = cli(value, { "x-foco-workspace": "FOC" });
    const before = await eventCount();
    for (const [path, extra] of [
      ["projects.create", { name: "Donde no es" }],
      ["tags.create", { name: "Donde no es" }],
      ["tasks.mine", {}],
      ["trash.list", {}],
      ["people.list", {}],
    ] as const) {
      const other = await call(path, { workspaceId: world.workspaces.otr, ...extra }, headers);
      expect([path, other.status, other.reason]).toEqual([path, 400, "workspace_mismatch"]);
    }
    expect(await eventCount()).toBe(before);
    const own = await call("tasks.mine", { workspaceId: world.workspaces.foc }, headers);
    expect(own.status).toBe(200);
    // Las estadísticas son de la cuenta: ahí el workspace es un filtro.
    const stats = await call("focus.stats", { workspaceId: world.workspaces.otr }, headers);
    expect(stats.reason).not.toBe("workspace_mismatch");
  });

  test("adv.token.structure-other-workspace: ni tableros ni carpetas fuera de lo que declara", async () => {
    // Una cuenta que es miembro de los dos: en el otro, declarándolo, sí puede.
    const both = await newAccount(db, "en_los_dos");
    await db.insert(member).values(
      [world.workspaces.foc, world.workspaces.otr].map((organizationId) => ({
        organizationId,
        userId: both.id,
        role: "member",
      })),
    );
    const [other] = await db
      .insert(projects)
      .values({
        workspaceId: world.workspaces.otr,
        name: "De otro",
        slug: "de-otro",
      })
      .returning({ id: projects.id });
    const value = await issue(both.id);
    const before = await eventCount();
    for (const path of ["boards.create", "folders.create"]) {
      const input = { projectId: other!.id, name: "Donde no es" };
      const res = await call(path, input, cli(value, { "x-foco-workspace": "FOC" }));
      expect([path, res.status]).toEqual([path, 404]);
    }
    expect(await eventCount()).toBe(before);
    const own = await call(
      "boards.create",
      { projectId: other!.id, name: "Donde sí" },
      cli(value, { "x-foco-workspace": "OTR" }),
    );
    expect(own.status).toBe(200);
  });

  test("adv.token.cross-workspace: donde es guest solo alcanza lo de sus grants", async () => {
    const value = await issue(world.people.guestView);
    const headers = cli(value, { "x-foco-workspace": "FOC" });
    const workspaceId = world.workspaces.foc;
    expect((await call("workspaces.list", undefined, headers)).status).toBe(200);
    expect((await call("people.list", { workspaceId }, headers)).status).toBe(403);
    const seen = await call("workspaces.structure", { slug: "foco" }, headers);
    expect(seen.status).toBe(200);
    expect(seen.text).toContain(world.resources.project);
    expect(seen.text).not.toContain(SPARE_RESOURCES.focProject);
    const create = await call("projects.create", { workspaceId, name: "Colado" }, headers);
    expect(create.status).toBe(403);
  });
});

/** Lo que cada scope abre. Un procedimiento nuevo nace cerrado a los tokens: abrirlo pasa por aquí. */
const BOTH = ["tasks.destinations"];
/** De cualquier token, tenga el scope que tenga: solo dice quién es. */
const ANY = ["tokens.current"];
const OPEN: Record<Scope, string[]> = {
  read: [
    "people.list",
    "tasks.filters",
    "tasks.get",
    "tasks.list",
    "tasks.mine",
    "trash.list",
    "workspaces.list",
    "workspaces.structure",
  ],
  write: [
    "boards.create",
    "boards.move",
    "boards.rename",
    "checklists.addItem",
    "checklists.create",
    "checklists.delete",
    "checklists.deleteItem",
    "checklists.rename",
    "checklists.updateItem",
    "folders.create",
    "folders.rename",
    "projects.create",
    "projects.rename",
    "tags.create",
    "tags.rename",
    "tasks.addTag",
    "tasks.create",
    "tasks.move",
    "tasks.removeTag",
    "tasks.restore",
    "tasks.setAssignees",
    "tasks.transfer",
    "tasks.trash",
    "tasks.update",
  ],
  pomodoro: [
    "focus.discard",
    "focus.export",
    "focus.pause",
    "focus.resume",
    "focus.settings",
    "focus.start",
    "focus.stats",
    "focus.status",
    "focus.stop",
    "focus.updateSettings",
  ],
};

/** Sin actor: la vista previa de una invitación, para quien tiene su enlace. */
const PUBLIC = ["invitations.preview"];

describe("scopes", () => {
  const paths = () =>
    Object.keys(appRouter._def.procedures).filter(
      (path) => !PUBLIC.includes(path) && !ANY.includes(path),
    );
  const scopesOf = (path: string): readonly Scope[] =>
    BOTH.includes(path) ? ["read", "write"] : ALL.filter((scope) => OPEN[scope].includes(path));

  test("adv.token.admin-via-token y can.token-cannot-archive-or-delete: con todos los scopes, solo lo abierto", async () => {
    const value = await issue(world.people.owner);
    const before = await eventCount();
    const closed = paths().filter((path) => scopesOf(path).length === 0);
    for (const path of [
      "projects.archive",
      "projects.unarchive",
      "boards.delete",
      "folders.delete",
      "columns.create",
      "columns.delete",
      "invitations.create",
      "people.remove",
      "people.changeRole",
      "workspaces.create",
      "workspaces.delete",
      "workspaces.transferOwnership",
      "session.setActive",
    ]) {
      expect(closed).toContain(path);
    }
    for (const path of closed) {
      const res = await call(path, {}, cli(value));
      expect([path, res.status, res.reason]).toEqual([path, 403, "session_only"]);
    }
    expect(await eventCount()).toBe(before);
  });

  test("cualquier token puede preguntar de quién es; una sesión no tiene token por el que preguntar", async () => {
    for (const path of ANY) {
      for (const scope of ALL) {
        const value = await issue(world.people.member, [scope]);
        const res = await call(path, undefined, cli(value));
        expect(res.status).toBe(200);
        expect(res.data).toMatchObject({ token: { name: "CLI", scopes: [scope] } });
        expect(res.text).not.toContain(value);
        const away = await call(path, undefined, cli(value, { "x-foco-workspace": "OTR" }));
        expect(away.status).toBe(404);
      }
      expect((await call(path, undefined, {})).status).toBe(400);
    }
  });

  test("adv.token.pomodoro-scope-task-mutation: cada scope abre lo suyo y nada más", async () => {
    const before = await eventCount();
    const limiter = createSessionLimiter({ points: 10_000, durationSeconds: 60 });
    const handler = handlerWith({ limiter });
    for (const scopes of [["read"], ["write"], ["pomodoro"], ["read", "write"]] as Scope[][]) {
      const value = await issue(world.people.owner, scopes);
      for (const path of paths()) {
        // Una entrada imposible: con el scope llega a la validación (400); sin él, ni eso.
        if (path === "focus.status" || path === "focus.settings" || path === "workspaces.list") {
          continue;
        }
        const res = await call(path, { "no-existe": 1 }, cli(value), handler);
        const needed = scopesOf(path);
        const expected =
          needed.length === 0
            ? [403, "session_only"]
            : needed.every((scope) => scopes.includes(scope))
              ? [400, undefined]
              : [403, "scope_missing"];
        expect([scopes, path, res.status, res.reason]).toEqual([scopes, path, ...expected]);
      }
    }
    expect(await eventCount()).toBe(before);
  });

  test("adv.token.pomodoro-start-with-task-needs-read: 403 exista o no la tarea, y sin sesión", async () => {
    const only = await issue(world.people.member, ["pomodoro"]);
    for (const taskId of [world.resources.task, crypto.randomUUID(), "FOC-1"]) {
      for (const key of ["FOC", "OTR", "ZZZZ"]) {
        const res = await call(
          "focus.start",
          { kind: "focus", taskId },
          cli(only, { "x-foco-workspace": key }),
        );
        expect([res.status, res.reason]).toEqual([403, "scope_missing"]);
      }
    }
    expect((await call("focus.status", undefined, cli(only))).data).toMatchObject({
      session: null,
    });
    expect((await call("focus.start", { kind: "focus" }, cli(only))).status).toBe(200);
    expect((await call("focus.discard", {}, cli(only))).status).toBe(200);
  });

  test("con `write` sin `read`, ninguna respuesta enseña lo que ya había en la tarea", async () => {
    const { id: taskId } = world.work.tasks.portada;
    const both = await issue(world.people.member, ["read", "write"]);
    const only = await issue(world.people.member, ["write"]);
    const { member } = world.people;
    await call("tasks.setAssignees", { taskId, userIds: [member] }, cli(both));
    const { title } = (await call("tasks.get", { taskId }, cli(both))).data as { title: string };
    expect(title.length).toBeGreaterThan(0);
    expect((await call("tasks.get", { taskId }, cli(only))).status).toBe(403);
    for (const priority of ["urgent", "urgent"]) {
      const res = await call("tasks.update", { taskId, changes: { priority } }, cli(only));
      expect(res.status).toBe(200);
      expect(res.text).not.toContain(title);
    }
    const none = await call("tasks.setAssignees", { taskId, add: [], remove: [] }, cli(only));
    expect(none.status).toBe(200);
    expect(none.text).not.toContain(member);
  });

  test("con `write` sin `read` escribe, y lo escrito es de su cuenta", async () => {
    const value = await issue(world.people.member, ["write"]);
    const name = "Desde la terminal";
    const res = await call(
      "projects.create",
      { workspaceId: world.workspaces.foc, name },
      cli(value),
    );
    expect(res.status).toBe(200);
    const made = (await db.select().from(projects)).filter(
      (row) => row.name === name && row.workspaceId === world.workspaces.foc,
    );
    expect(made).toHaveLength(1);
  });
});

describe("límites", () => {
  test("adv.token.bruteforce-ratelimit: 429 por IP; un token bueno de esa red sigue valiendo", async () => {
    const handler = handlerWith();
    const good = await issue(world.people.member);
    const from = (ip: string, value: string) =>
      // Lo que mande el cliente delante no cambia a quién se cuenta.
      cli(value, { "x-forwarded-for": `${crypto.randomUUID()}, ${ip}` });
    const random = () =>
      `foco_pat_${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url")}`;
    const statuses: number[] = [];
    for (let i = 0; i < 100; i++) {
      statuses.push(
        (await call("workspaces.list", undefined, from("203.0.113.7", random()), handler)).status,
      );
    }
    expect(statuses.slice(0, 20)).toEqual(Array(20).fill(401));
    expect(statuses.slice(20)).toEqual(Array(80).fill(429));
    const same = await call("workspaces.list", undefined, from("203.0.113.7", good), handler);
    expect(same.status).toBe(200);
    const other = await call("workspaces.list", undefined, from("203.0.113.8", random()), handler);
    expect(other.status).toBe(401);
  });

  test("por token: gasta su cupo, también en lo que se le deniega, y no el de otro", async () => {
    const handler = handlerWith({
      limiter: createSessionLimiter({ points: 3, durationSeconds: 60 }),
    });
    const [one, two] = [await issue(world.people.member), await issue(world.people.member)];
    expect((await call("workspaces.list", undefined, cli(one), handler)).status).toBe(200);
    expect((await call("projects.archive", {}, cli(one), handler)).status).toBe(403);
    expect((await call("workspaces.list", undefined, cli(one), handler)).status).toBe(200);
    expect((await call("workspaces.list", undefined, cli(one), handler)).status).toBe(429);
    expect((await call("workspaces.list", undefined, cli(two), handler)).status).toBe(200);
  });
});
