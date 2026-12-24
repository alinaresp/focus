// El router de trabajo por el adaptador HTTP real (F1-T10): el recorrido de una tarea con su evento
// en cada mutación, el límite por sesión (api.rate-limit-per-session), los datos de un arrastre
// falsificado (dnd.drag-data-not-trusted, por API) y el grant de comentario que no edita
// (escalation.guest-comment-grant-cannot-edit-title, por tRPC).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createLogger, createSessionLimiter, type SessionLimiter } from "@foco/core";
import { Writable } from "node:stream";
import { createTestDb, type TestDb } from "../../core/test/db";
import { createWorld, type World } from "../../core/test/fixtures/world";
import { eventTypesSince, lastEventSeq, taskRow as readTask } from "../../core/test/inspect";
import { createApiHandler } from "./handler";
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

/** Sesión de test: `x-test-user` dice quién llama y `x-test-session`, con qué sesión. */
const headerSession: SessionReader = async (headers) => {
  const userId = headers.get("x-test-user");
  if (userId === null) return null;
  return { sessionId: headers.get("x-test-session") ?? userId, userId, activeWorkspaceId: null };
};

const mailer: ApiMailer = { invitation: async () => {}, ownershipTransfer: async () => {} };
const quiet = new Writable({ write: (_chunk, _encoding, done) => done() });

function handlerWith(limiter?: SessionLimiter) {
  return createApiHandler({
    services: { db, appUrl: "http://foco.test", signupEmails: [], mailer },
    readSession: headerSession,
    log: createLogger({ service: "test", level: "silent" }, quiet),
    ...(limiter === undefined ? {} : { limiter }),
  });
}

type Handler = ReturnType<typeof handlerWith>;

interface Reply {
  status: number;
  data: unknown;
  error?: { message: string; data: Record<string, unknown> };
}

async function call(
  path: string,
  as: string,
  input?: unknown,
  options: { method?: "GET" | "POST"; handler?: Handler; session?: string } = {},
): Promise<Reply> {
  const method =
    options.method ?? (path.endsWith(".list") || path.endsWith(".mine") ? "GET" : "POST");
  const headers: Record<string, string> = { "content-type": "application/json", "x-test-user": as };
  if (options.session !== undefined) headers["x-test-session"] = options.session;
  const query =
    method === "GET" && input !== undefined
      ? `?input=${encodeURIComponent(JSON.stringify(input))}`
      : "";
  const response = await (options.handler ?? handlerWith())(
    new Request(`http://foco.test/api/trpc/${path}${query}`, {
      method,
      headers,
      ...(method === "POST" ? { body: JSON.stringify(input ?? null) } : {}),
    }),
  );
  const body = (await response.json()) as {
    result?: { data: unknown };
    error?: { message: string; data: Record<string, unknown> };
  };
  return {
    status: response.status,
    data: body.result?.data,
    ...(body.error === undefined ? {} : { error: body.error }),
  };
}

const lastSeq = () => lastEventSeq(db);
const typesSince = (seq: number) => eventTypesSince(db, seq);
const taskRow = (id: string) => readTask(db, id);

describe("el recorrido de una tarea por el router tRPC", () => {
  test("crear, mover, transferir, asignar, papelera y restaurar: cada mutación deja su evento", async () => {
    const member = world.people.member;
    const { tablero, campana } = world.work.boards;
    const start = await lastSeq();

    const created = await call("tasks.create", member, {
      boardId: tablero.boardId,
      title: "Por la API",
      priority: "high",
      dueDate: "2026-12-24",
    });
    expect(created.status).toBe(200);
    const { taskId, key } = created.data as { taskId: string; key: string };
    expect(key).toMatch(/^FOC-\d+$/);
    expect(await typesSince(start)).toEqual(["task.created"]);

    let seq = await lastSeq();
    const moved = await call("tasks.move", member, {
      taskId: key,
      columnId: tablero.columns.active,
      afterTaskId: null,
    });
    expect(moved.status).toBe(200);
    expect(await typesSince(seq)).toEqual(["task.moved"]);

    seq = await lastSeq();
    const transferred = await call("tasks.transfer", member, { taskId, boardId: campana.boardId });
    expect(transferred.status).toBe(200);
    expect((await taskRow(taskId)).boardId).toBe(campana.boardId);
    expect(await typesSince(seq)).toEqual(["task.transferred"]);

    // Asignada a quien llama: sale en Mis tareas hasta que va a la papelera.
    expect((await call("tasks.setAssignees", member, { taskId, userIds: [member] })).status).toBe(
      200,
    );
    const mine = () => call("tasks.mine", member, { workspaceId: world.workspaces.foc });
    const assigned = await mine();
    expect(assigned.status).toBe(200);
    expect(JSON.stringify(assigned.data)).toContain(taskId);

    seq = await lastSeq();
    expect((await call("tasks.trash", member, { taskId })).status).toBe(200);
    expect(await typesSince(seq)).toEqual(["task.trashed"]);
    // trash.hidden-everywhere (API): ni en el tablero ni en Mis tareas.
    const listed = await call("tasks.list", member, { boardId: campana.boardId });
    expect(JSON.stringify(listed.data)).not.toContain(taskId);
    const hidden = await mine();
    expect(hidden.status).toBe(200);
    expect(JSON.stringify(hidden.data)).not.toContain(taskId);

    seq = await lastSeq();
    expect((await call("tasks.restore", member, { taskId })).status).toBe(200);
    expect(await typesSince(seq)).toEqual(["task.restored"]);
    const back = await call("tasks.list", member, { boardId: campana.boardId });
    expect(JSON.stringify(back.data)).toContain(taskId);
  });

  test("sin sesión, 401; una tarea de otro workspace, 404 por clave y por UUID", async () => {
    const response = await handlerWith()(
      new Request("http://foco.test/api/trpc/tasks.trash", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ taskId: world.work.tasks.portada.id }),
      }),
    );
    expect(response.status).toBe(401);
    const { factura } = world.work.tasks;
    for (const taskId of [factura.id, `OTR-${factura.number}`]) {
      const res = await call("tasks.trash", world.people.member, { taskId });
      expect(res.status).toBe(404);
    }
  });
});

describe("dnd.drag-data-not-trusted (por API)", () => {
  test("un soltar con datos inventados no cambia nada ni emite", async () => {
    const { portada, factura } = world.work.tasks;
    const { tablero, ajeno, campana } = world.work.boards;
    const member = world.people.member;
    const before = await taskRow(portada.id);
    const seq = await lastSeq();
    const forged = [
      // Campos que solo el servidor decide: la forma estricta los rechaza.
      { taskId: portada.id, columnId: tablero.columns.done, position: "a0" },
      { taskId: portada.id, columnId: tablero.columns.done, boardId: ajeno.boardId },
      { taskId: portada.id, columnId: tablero.columns.done, workspaceId: world.workspaces.otr },
      // Ids que no son lo que dicen: se resuelven de nuevo y no existen para quien llama.
      { taskId: portada.id, columnId: ajeno.columns.done },
      { taskId: portada.id, columnId: tablero.columns.done, afterTaskId: factura.id },
      { taskId: factura.id, columnId: tablero.columns.done },
      // Una columna de otro tablero del mismo workspace: mover no cambia de tablero.
      { taskId: portada.id, columnId: campana.columns.done },
      { taskId: "FOC-999999", columnId: tablero.columns.done },
      { taskId: portada.id, columnId: "no-uuid" },
    ];
    for (const input of forged) {
      const res = await call("tasks.move", member, input);
      expect(res.status === 400 || res.status === 404).toBe(true);
    }
    expect(await taskRow(portada.id)).toEqual(before);
    expect(await typesSince(seq)).toEqual([]);
  });
});

describe("escalation.guest-comment-grant-cannot-edit-title (por tRPC)", () => {
  test("un guest con grant de comentario no cambia el título: 403 y sin evento", async () => {
    const { portada } = world.work.tasks;
    const before = await taskRow(portada.id);
    const seq = await lastSeq();
    const res = await call("tasks.update", world.people.guestComment, {
      taskId: portada.id,
      changes: { title: "Secuestrada" },
    });
    expect(res.status).toBe(403);
    expect((await taskRow(portada.id)).title).toBe(before.title);
    expect(await typesSince(seq)).toEqual([]);
    // Tampoco la mueve, la manda a la papelera ni cambia asignados.
    for (const [path, input] of [
      ["tasks.move", { taskId: portada.id, columnId: world.work.boards.tablero.columns.done }],
      ["tasks.trash", { taskId: portada.id }],
      ["tasks.setAssignees", { taskId: portada.id, userIds: [world.people.guestComment] }],
    ] as const) {
      expect((await call(path, world.people.guestComment, input)).status).toBe(403);
    }
    expect(await taskRow(portada.id)).toEqual(before);
  });
});

describe("api.rate-limit-per-session", () => {
  test("1000 peticiones en un minuto con una sesión: 429 tras el límite, con la espera", async () => {
    const handler = handlerWith(createSessionLimiter({ points: 600, durationSeconds: 60 }));
    // Una lectura ligera: cuenta lo mismo y las 1000 caben de sobra en la ventana de un minuto.
    const statuses: number[] = [];
    let limited: Reply | undefined;
    for (let i = 0; i < 1000; i += 1) {
      const res = await call("workspaces.list", world.people.member, undefined, {
        handler,
        session: "sesion-a",
      });
      statuses.push(res.status);
      if (res.status === 429) limited ??= res;
    }
    expect(statuses.slice(0, 600).every((s) => s === 200)).toBe(true);
    expect(statuses.slice(600).every((s) => s === 429)).toBe(true);
    expect(limited?.error?.data["retryAfterSeconds"]).toBeGreaterThan(0);
    // Otra sesión, aunque sea de la misma persona, tiene su propio cupo.
    const other = await call("workspaces.list", world.people.member, undefined, {
      handler,
      session: "sesion-b",
    });
    expect(other.status).toBe(200);
  }, 120_000);

  test("cada procedimiento de un lote cuenta: un lote no esquiva el límite", async () => {
    const handler = handlerWith(createSessionLimiter({ points: 5, durationSeconds: 60 }));
    const paths = Array.from({ length: 8 }, () => "workspaces.list").join(",");
    const response = await handler(
      new Request(`http://foco.test/api/trpc/${paths}?batch=1&input=${encodeURIComponent("{}")}`, {
        method: "GET",
        headers: { "x-test-user": world.people.member, "x-test-session": "lote" },
      }),
    );
    const body = (await response.json()) as {
      result?: unknown;
      error?: { data: { httpStatus: number } };
    }[];
    const statuses = body.map((entry) =>
      entry.error === undefined ? 200 : entry.error.data.httpStatus,
    );
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429, 429, 429]);
  });
});

describe("foco por HTTP", () => {
  const read = (path: string, as: string, input?: unknown) =>
    call(path, as, input, { method: "GET" });

  test("iniciar, pausar, reanudar y detener; la sesión que ya no es, 409", async () => {
    const me = world.people.member;
    const taskId = world.work.tasks.portada.id;
    const started = await call("focus.start", me, { kind: "focus", taskId, minutes: 50 });
    expect(started.data).toMatchObject({
      session: { status: "running", plannedMinutes: 50, task: { visible: true, taskId } },
    });
    const { id: sessionId } = (started.data as { session: { id: string } }).session;
    expect((await call("focus.start", me, { kind: "focus" })).error?.data).toMatchObject({
      code: "CONFLICT",
      reason: "focus_active",
    });
    const other = await call("focus.stop", me, { sessionId: crypto.randomUUID() });
    expect(other.error?.data).toMatchObject({ code: "CONFLICT", reason: "focus_changed" });
    expect((await call("focus.pause", me, { sessionId })).status).toBe(200);
    expect((await read("focus.status", me)).data).toMatchObject({ session: { status: "paused" } });
    expect((await call("focus.resume", me, { sessionId })).status).toBe(200);
    expect((await call("focus.stop", me, { sessionId })).data).toMatchObject({ session: null });
    expect((await read("focus.stats", me, { days: 1 })).data).toMatchObject({ sessions: 1 });
  });

  test("adv.token.stats-other-user: ni otra cuenta ni una hora caben en la entrada", async () => {
    const { member: me, owner } = world.people;
    for (const path of ["focus.stats", "focus.export"]) {
      expect((await read(path, me, { userId: owner })).status).toBe(400);
    }
    const now = "2026-01-01T00:00:00Z";
    expect((await call("focus.start", me, { kind: "focus", startedAt: now })).status).toBe(400);
    expect((await call("focus.start", me, { kind: "focus", userId: owner })).status).toBe(400);
    expect((await call("focus.updateSettings", me, { userId: owner, sound: false })).status).toBe(
      400,
    );
    expect((await call("focus.updateSettings", me, { focusMinutes: 0 })).status).toBe(400);
    expect((await read("focus.settings", owner)).data).toMatchObject({ sound: true });
  });
});
