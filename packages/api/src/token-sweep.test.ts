// adv.token.leaked-sweep: un token filtrado contra toda la API. Recorre el router, así que cada
// procedimiento nuevo entra solo: con lo de otro workspace y con entradas absurdas, ninguno falla por
// dentro, ninguno enseña nada ajeno y nada cambia.
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  addChecklistItem,
  createChecklist,
  createFolder,
  createLogger,
  createTag,
  type Scope,
  type SessionLimiter,
  startFocus,
} from "@foco/core";
import { createTestDb, type TestDb } from "../../core/test/db";
import {
  createWorld,
  SPARE_RESOURCES,
  type World,
  type WorldPerson,
} from "../../core/test/fixtures/world";
import { session } from "../../core/test/invitations";
import { issueToken } from "../../core/test/tokens";
import { createApiHandler } from "./handler";
import { appRouter } from "./router";

const SECRET = "Solo del otro workspace";
let db: TestDb;
let world: World;
/** Una fila de cada clase en el otro workspace, de su dueño. */
let theirs: Record<
  "folderId" | "checklistId" | "itemId" | "tagId" | "tokenId" | "sessionId",
  string
>;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  for (const [table, column] of [
    ["projects", "name"],
    ["boards", "name"],
    ["tasks", "title"],
  ]) {
    await db.execute(
      `UPDATE ${table} SET ${column} = '${SECRET}' WHERE workspace_id = '${world.workspaces.otr}'`,
    );
  }
  await db.execute(
    `UPDATE organization SET name = '${SECRET}' WHERE id = '${world.workspaces.otr}'`,
  );
  const actor = session(world.people.outsider);
  const taskId = world.work.tasks.factura.id;
  const projectId = SPARE_RESOURCES.otrProject;
  const { folderId } = await createFolder(db, { actor, projectId, name: SECRET });
  const workspaceId = world.workspaces.otr;
  const { tagId } = await createTag(db, { actor, workspaceId, name: SECRET });
  const { checklistId } = await createChecklist(db, { actor, taskId, name: SECRET });
  const { itemId } = await addChecklistItem(db, { actor, taskId, checklistId, text: SECRET });
  const { session: focus } = await startFocus(db, { actor, kind: "focus", taskId });
  const { token } = await issueToken(db, {
    actor,
    name: SECRET,
    scopes: ["read"],
    expiresInDays: null,
  });
  theirs = { folderId, checklistId, itemId, tagId, tokenId: token.tokenId, sessionId: focus!.id };
});
afterAll(() => db.close());

const issue = async (who: WorldPerson, scopes: Scope[] = ["read", "write", "pomodoro"]) =>
  (
    await issueToken(db, {
      actor: session(world.people[who]),
      name: "Filtrado",
      scopes,
      expiresInDays: null,
    })
  ).value;

interface Schema {
  shape?: Record<string, unknown>;
  options?: Schema[];
  unwrap?: () => Schema;
  safeParse: (value: unknown) => { success: boolean };
}
interface Procedure {
  _def: { type: "query" | "mutation"; inputs: Schema[] };
}
/** Los campos de una entrada; una lista por cada forma que admita. */
function formsOf(schema: Schema): string[][] {
  if (schema.shape !== undefined) return [Object.keys(schema.shape)];
  if (schema.options !== undefined) return schema.options.flatMap(formsOf);
  return schema.unwrap === undefined ? [[]] : formsOf(schema.unwrap());
}
const procedures = Object.entries(
  appRouter._def.procedures as unknown as Record<string, Procedure>,
).map(([path, { _def }]) => ({
  path,
  type: _def.type,
  forms: _def.inputs.length === 0 ? [[]] : _def.inputs.flatMap(formsOf),
  accepts: (input: unknown) => _def.inputs.every((schema) => schema.safeParse(input).success),
}));
/** Los que contestan a cualquier token, y solo con lo de su cuenta o lo de esa invitación. */
const OWN = new Set([
  "focus.settings",
  "focus.status",
  "focus.updateSettings",
  "invitations.preview",
  "tokens.current",
  "workspaces.list",
]);

/** Sin límites de tasa: taparían lo que contesta cada uno. */
function sender() {
  const free: SessionLimiter = { consume: async () => {}, ensureWithin: async () => {} };
  const handler = createApiHandler({
    services: {
      db,
      appUrl: "http://foco.test",
      signupEmails: [],
      mailer: { invitation: async () => {}, ownershipTransfer: async () => {} },
    },
    readSession: async () => null,
    log: createLogger({ service: "test", level: "silent" }),
    limiter: free,
    invalidTokens: free,
    publicReads: free,
    emails: free,
  });
  return async (
    token: string,
    { path, type }: { path: string; type: string },
    input: unknown,
    workspace: string | null = "FOC",
  ) => {
    const url = `http://foco.test/api/trpc/${path}`;
    const headers = {
      authorization: `Bearer ${token}`,
      "x-foco-client": "cli",
      ...(workspace === null ? {} : { "x-foco-workspace": workspace }),
      "content-type": "application/json",
    };
    const body = JSON.stringify(input);
    const response = await handler(
      type === "query"
        ? new Request(
            body === undefined ? url : `${url}?${new URLSearchParams({ input: body }).toString()}`,
            { headers },
          )
        : new Request(url, { method: "POST", headers, ...(body === undefined ? {} : { body }) }),
    );
    // El id de cada petición no dice nada.
    const text = (await response.text()).replace(/"requestId":"[^"]*",?/, "");
    return { status: response.status, text };
  };
}

/** Todo lo que hay, para ver que nada cambia. */
const contents = async () =>
  (
    await db.execute(`
      select (select count(*) from events) events, (select count(*) from tasks) tasks,
        (select count(*) from projects) projects, (select count(*) from boards) boards,
        (select count(*) from member) members, (select count(*) from invitation) invitations,
        (select count(*) from api_tokens where revoked_at is null) tokens`)
  ).rows;

/** Por qué se le dice que no a un token, además de «no existe» (404). */
const REFUSALS = [
  "session_only",
  "scope_missing",
  "workspace_mismatch",
  // Pausar, seguir o parar es siempre el foco propio, y no hay ninguno.
  "no_focus_session",
];

/** Un valor ajeno y de verdad, o creíble, para cada campo que piden los procedimientos. */
function foreign(): Record<string, unknown> {
  const { ajeno } = world.work.boards;
  const task = world.work.tasks.factura.id;
  return {
    workspaceId: world.workspaces.otr,
    projectId: SPARE_RESOURCES.otrProject,
    boardId: ajeno.boardId,
    columnId: ajeno.columns.done,
    targetColumnId: ajeno.columns.done,
    afterColumnId: ajeno.columns.closed,
    invitationId: world.invitations.outsiderToFoc,
    userId: world.people.outsider,
    toUserId: world.people.outsider,
    userIds: [world.people.member],
    add: [world.people.member],
    remove: [world.people.outsider],
    resourceId: SPARE_RESOURCES.otrProject,
    resourceType: "project",
    ...theirs,
    taskId: task,
    afterTaskId: task,
    parentId: task,
    ref: "OTR-1",
    key: "OTR",
    confirmKey: "OTR",
    slug: "otro",
    ...Object.fromEntries(["title", "name", "text"].map((k) => [k, "Escrito con un token ajeno"])),
    role: "admin",
    level: "edit",
    category: "done",
    kind: "focus",
    expiresInDays: 30,
    email: "ajena@foco.test",
    scopes: ["read"],
    done: true,
    changes: { title: "Escrito con un token ajeno" },
    from: "2026-12-01",
    to: "2026-12-31",
  };
}

/** Lo mismo, con ids y claves que no son de nadie. */
function missing(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(missing);
  if (typeof value !== "string") return value;
  if (/^[0-9a-f-]{36}$/.test(value)) return crypto.randomUUID();
  return value.replace(/^OTR/, "ZZZ").replace(/^otro$/, "nadie");
}

test("adv.token.leaked-sweep: con ids de otro workspace, ningún procedimiento enseña ni cambia nada", async () => {
  expect(procedures.length).toBeGreaterThan(60);
  const send = sender();
  const values = foreign();
  const holders = {
    todo: await issue("member"),
    lectura: await issue("member", ["read"]),
    invitada: await issue("guestView"),
  };
  const before = await contents();
  const wrong: string[] = [];
  // El workspace que declara el token es el suyo, ninguno o el ajeno.
  const declared = ["FOC", null, "OTR"];
  for (const procedure of procedures) {
    for (const fields of procedure.forms) {
      const input = Object.fromEntries(
        fields.filter((field) => field in values).map((field) => [field, values[field]]),
      );
      // Si no pasa la validación, no se ha probado nada: le falta un valor en `foreign`.
      if (!procedure.accepts(input)) wrong.push(`${procedure.path}: entrada incompleta`);
      const nobodys = Object.fromEntries(
        Object.entries(input).map(([field, value]) => [field, missing(value)]),
      );
      for (const [who, token] of Object.entries(holders)) {
        for (const workspace of declared) {
          const { status, text } = await send(token, procedure, input, workspace);
          const where = `${who} · ${workspace} · ${procedure.path}: ${status} ${text.slice(0, 200)}`;
          if (text.includes(SECRET)) wrong.push(where);
          if (status === 200 && OWN.has(procedure.path)) continue;
          const reason = /"reason":"([a-z_]+)"/.exec(text)?.[1];
          if (status !== 404 && !REFUSALS.includes(reason ?? "")) wrong.push(where);
          // Lo ajeno y lo que no existe se contestan igual.
          const none = await send(token, procedure, nobodys, workspace);
          if (none.status !== status || none.text !== text) {
            wrong.push(`${where} ≠ ${none.status} ${none.text.slice(0, 200)}`);
          }
        }
      }
    }
  }
  expect(wrong).toEqual([]);
  expect(await contents()).toEqual(before);
}, 60_000);

test("adv.token.leaked-sweep: con entradas absurdas, ninguno falla por dentro", async () => {
  const send = sender();
  const token = await issue("member");
  const before = await contents();
  const wrong: string[] = [];
  const absurd = [
    undefined,
    null,
    0,
    "x",
    [],
    { taskId: "../../etc/passwd", boardId: "\u0000", workspaceId: "'; DROP TABLE tasks;--" },
    { taskId: { $ne: null }, boardId: ["x"], projectId: "a".repeat(200_000) },
    JSON.parse('{"__proto__":{"admin":true},"constructor":1}') as unknown,
  ];
  for (const procedure of procedures) {
    for (const input of absurd) {
      const { status, text } = await send(token, procedure, input);
      if (status >= 500) wrong.push(`${procedure.path} ${JSON.stringify(input)?.slice(0, 60)}`);
      expect(text).not.toContain("DROP TABLE");
    }
  }
  expect(wrong).toEqual([]);
  expect(await contents()).toEqual(before);
}, 60_000);
