// adv.pomodoro.concurrent-start y otras carreras sobre una misma sesión, con conexiones de verdad.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { addProject } from "../../../test/work";
import { clearFocus, passMinutes, sessionsOf } from "../../../test/focus";
import { session, token } from "../../../test/invitations";
import { createPgTestDb, waitForBackend, waitForBlockedBy } from "../../../test/pg";
import { pgWorkspace } from "../../../test/pg-workspace";
import { addBoard, addTask } from "../../../test/work";
import { NotFound } from "../../errors";
import { completeFocus } from "./complete";
import { pauseFocus } from "./pause";
import { resumeFocus } from "./resume";
import { startFocus } from "./start";
import { stopFocus } from "./stop";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let me: string;
let workspaceId: string;
let projectId: string;
beforeAll(async () => {
  db = await createPgTestDb({ max: 8 });
  ({ ownerId: me, workspaceId, projectId } = await pgWorkspace(db, "FOC"));
});
afterAll(() => db.close());
beforeEach(() => clearFocus(db, me));

const settle = async (runs: Promise<unknown>[]) => {
  const results = await Promise.allSettled(runs);
  return {
    ok: results.filter((r) => r.status === "fulfilled").length,
    reasons: results.flatMap((r) =>
      r.status === "rejected" ? [(r.reason as { reason?: string }).reason ?? String(r.reason)] : [],
    ),
  };
};

const count = async (type: string) => {
  const { rows } = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM events WHERE type = ${type}`,
  );
  return rows[0]!.n;
};

describe("adv.pomodoro.concurrent-start", () => {
  test("ocho inicios a la vez, desde la web y el CLI: una sola sesión", async () => {
    const before = await count("pomodoro.started");
    const { ok, reasons } = await settle(
      Array.from({ length: 8 }, (_, i) =>
        startFocus(db, { actor: i % 2 === 0 ? session(me) : token(me), kind: "focus" }),
      ),
    );
    expect(ok).toBe(1);
    expect(reasons).toEqual(Array(7).fill("focus_active"));
    expect(await sessionsOf(db, me)).toHaveLength(1);
    expect((await count("pomodoro.started")) - before).toBe(1);
  });

  test("con una que ya llegó a cero, se cierra una vez y empieza una sola", async () => {
    await startFocus(db, { actor: session(me), kind: "focus" });
    await passMinutes(db, me, 60);
    const before = await count("pomodoro.completed");
    const { ok, reasons } = await settle(
      Array.from({ length: 6 }, () => startFocus(db, { actor: session(me), kind: "break" })),
    );
    expect(ok).toBe(1);
    expect(reasons).toEqual(Array(5).fill("focus_active"));
    expect((await count("pomodoro.completed")) - before).toBe(1);
    expect((await sessionsOf(db, me)).map((s) => s.status)).toEqual(["completed", "running"]);
  });
});

test("pausas y reanudaciones cruzadas nunca se solapan ni dejan la sesión a medias", async () => {
  const actor = session(me);
  await startFocus(db, { actor, kind: "focus" });
  const { reasons } = await settle(
    Array.from({ length: 24 }, (_, i) => (i % 2 === 0 ? pauseFocus : resumeFocus)(db, { actor })),
  );
  expect(reasons).toEqual([]);
  const [row] = await sessionsOf(db, me);
  const open = row!.pauses.filter((p) => p.resumedAt === null).length;
  expect(open).toBe(row!.status === "paused" ? 1 : 0);
  expect(row!.timerGeneration).toBe(row!.pauses.length * 2 - open);
});

test("detener dos veces a la vez cuenta una", async () => {
  const actor = session(me);
  await startFocus(db, { actor, kind: "focus" });
  const before = await count("pomodoro.completed");
  const { ok, reasons } = await settle([stopFocus(db, { actor }), stopFocus(db, { actor })]);
  expect([ok, reasons]).toEqual([1, ["no_focus_session"]]);
  expect((await count("pomodoro.completed")) - before).toBe(1);
});

test("un inicio que tarda no se salta el foco que otro cliente completa entretanto", async () => {
  await db.execute(sql`CREATE FUNCTION slow_cli() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.5); RETURN NEW; END $$`);
  await db.execute(sql`CREATE TRIGGER slow_cli BEFORE INSERT ON pomodoro_sessions
    FOR EACH ROW WHEN (NEW.actor_client = 'cli') EXECUTE FUNCTION slow_cli()`);
  try {
    const slow = startFocus(db, { actor: token(me), kind: "focus" });
    await waitForBackend(db, "PgSleep");
    const web = session(me);
    await settle([
      startFocus(db, { actor: web, kind: "focus" }).then(() => stopFocus(db, { actor: web })),
    ]);
    await settle([slow]);
    const sessions = await sessionsOf(db, me);
    expect(sessions.map((s) => s.cycleIndex)).toEqual(sessions.map((_, i) => i + 1));
  } finally {
    await db.execute(sql`DROP FUNCTION slow_cli() CASCADE`);
  }
});

test("un job que ya se está ejecutando al pausar no cierra la sesión reanudada", async () => {
  const actor = session(me);
  const { session: started } = await startFocus(db, { actor, kind: "focus" });
  const old = { sessionId: started!.id, generation: 0 };
  await passMinutes(db, me, 20);
  // La pausa tiene su turno y aún no ha confirmado cuando llega el job.
  await db.execute(sql`CREATE FUNCTION slow_pause() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(1); RETURN NEW; END $$`);
  await db.execute(sql`CREATE TRIGGER slow_pause BEFORE INSERT ON pomodoro_pauses
    FOR EACH ROW EXECUTE FUNCTION slow_pause()`);
  try {
    const pausing = pauseFocus(db, { actor });
    await waitForBackend(db, "PgSleep");
    const job = completeFocus(db, old);
    await waitForBackend(db, "advisory");
    await pausing;
    expect(await job).toEqual({ completed: false, retryAt: null });
  } finally {
    await db.execute(sql`DROP FUNCTION slow_pause() CASCADE`);
  }
  await resumeFocus(db, { actor });
  await passMinutes(db, me, 10);
  expect(await completeFocus(db, old)).toEqual({ completed: false, retryAt: null });
  expect((await completeFocus(db, { ...old, generation: 2 })).completed).toBe(true);
});

test("si la tarea pasa a un proyecto que ya no puede leer mientras empieza, no existe", async () => {
  const board = await addBoard(db, { workspaceId, projectId });
  const task = await addTask(db, {
    workspaceId,
    boardId: board.boardId,
    columnId: board.columns.active,
  });
  const hidden = await addBoard(db, {
    workspaceId,
    projectId: await addProject(db, { workspaceId }),
  });
  const { rows } = await db.execute<{ id: string }>(
    sql`INSERT INTO "user" (name, email, handle, email_verified)
        VALUES ('invi', 'invi@foco.test', 'invi', true) RETURNING id`,
  );
  const guest = rows[0]!.id;
  await db.execute(sql`INSERT INTO member (organization_id, user_id, role)
                       VALUES (${workspaceId}, ${guest}, 'guest')`);
  await db.execute(sql`INSERT INTO grants (user_id, workspace_id, resource_type, resource_id, level,
                       granted_by) VALUES (${guest}, ${workspaceId}, 'project', ${projectId}, 'view', ${me})`);
  let starting: Promise<unknown> = Promise.resolve();
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT 1 FROM tasks WHERE id = ${task.id} FOR UPDATE`);
    starting = startFocus(db, { actor: session(guest), kind: "focus", taskId: task.id });
    starting.catch(() => undefined);
    await waitForBackend(db, "transactionid");
    await tx.execute(sql`UPDATE tasks SET board_id = ${hidden.boardId},
                         column_id = ${hidden.columns.active} WHERE id = ${task.id}`);
  });
  const failure = await starting.catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(NotFound);
  expect(await sessionsOf(db, guest)).toEqual([]);
});

test("si la tarea se va a la papelera mientras empieza, no se liga a ella", async () => {
  const board = await addBoard(db, { workspaceId, projectId });
  const task = await addTask(db, {
    workspaceId,
    boardId: board.boardId,
    columnId: board.columns.active,
  });
  let starting: Promise<unknown> = Promise.resolve();
  await db.transaction(async (tx) => {
    // El mismo bloqueo que toma `tasks.trash`.
    await tx.execute(sql`SELECT 1 FROM tasks WHERE id = ${task.id} FOR NO KEY UPDATE`);
    starting = startFocus(db, { actor: session(me), kind: "focus", taskId: task.id });
    starting.catch(() => undefined);
    await waitForBackend(db, "transactionid");
    await tx.execute(sql`UPDATE tasks SET deleted_at = now() WHERE id = ${task.id}`);
  });
  const failure = await starting.catch((error: unknown) => error);
  expect(failure).toMatchObject({ name: "Conflict", reason: "task_trashed" });
  expect(await sessionsOf(db, me)).toEqual([]);
});

test("adv.pomodoro.archived-project: si se archiva el proyecto mientras empieza, no se liga", async () => {
  const project = await addProject(db, { workspaceId });
  const board = await addBoard(db, { workspaceId, projectId: project });
  const task = await addTask(db, {
    workspaceId,
    boardId: board.boardId,
    columnId: board.columns.active,
  });
  let starting: Promise<unknown> = Promise.resolve();
  await db.transaction(async (tx) => {
    // El mismo bloqueo que toma `projects.archive`.
    await tx.execute(sql`SELECT 1 FROM projects WHERE id = ${project} FOR NO KEY UPDATE`);
    starting = startFocus(db, { actor: session(me), kind: "focus", taskId: task.id });
    starting.catch(() => undefined);
    await waitForBackend(db, "transactionid");
    await tx.execute(sql`UPDATE projects SET archived_at = now() WHERE id = ${project}`);
  });
  const failure = await starting.catch((error: unknown) => error);
  expect(failure).toMatchObject({ name: "Conflict", reason: "project_archived" });
  expect(await sessionsOf(db, me)).toEqual([]);
});

test("adv.pomodoro.archived-project: si se transfiere a uno que se está archivando, tampoco", async () => {
  const origin = await addBoard(db, { workspaceId, projectId });
  const closing = await addProject(db, { workspaceId });
  const target = await addBoard(db, { workspaceId, projectId: closing });
  const task = await addTask(db, {
    workspaceId,
    boardId: origin.boardId,
    columnId: origin.columns.active,
  });
  let starting: Promise<unknown> = Promise.resolve();
  let settled = false;
  await db.transaction(async (archiving) => {
    // Los mismos bloqueos que toman `projects.archive` y `tasks.transfer`.
    await archiving.execute(sql`SELECT 1 FROM projects WHERE id = ${closing} FOR NO KEY UPDATE`);
    await archiving.execute(sql`UPDATE projects SET archived_at = now() WHERE id = ${closing}`);
    await db.transaction(async (transfer) => {
      await transfer.execute(sql`SELECT 1 FROM tasks WHERE id = ${task.id} FOR UPDATE`);
      starting = startFocus(db, { actor: session(me), kind: "focus", taskId: task.id });
      starting.then(
        () => (settled = true),
        () => (settled = true),
      );
      await waitForBackend(db, "transactionid");
      await transfer.execute(sql`UPDATE tasks SET board_id = ${target.boardId},
                                 column_id = ${target.columns.active} WHERE id = ${task.id}`);
    });
    // Lo para el archivado del proyecto al que ha ido a parar; sin mirarlo, habría acabado ya.
    await Promise.race([starting.catch(() => undefined), waitForBlockedBy(db, archiving)]);
    expect(settled).toBe(false);
  });
  const failure = await starting.catch((error: unknown) => error);
  expect(failure).toMatchObject({ name: "Conflict", reason: "project_archived" });
  expect(await sessionsOf(db, me)).toEqual([]);
});

test("si se transfiere a otro proyecto abierto mientras empieza, se liga igual y en su sitio nuevo", async () => {
  const origin = await addBoard(db, { workspaceId, projectId });
  const other = await addProject(db, { workspaceId });
  const target = await addBoard(db, { workspaceId, projectId: other });
  const task = await addTask(db, {
    workspaceId,
    boardId: origin.boardId,
    columnId: origin.columns.active,
  });
  let starting: Promise<unknown> = Promise.resolve();
  await db.transaction(async (transfer) => {
    await transfer.execute(sql`SELECT 1 FROM tasks WHERE id = ${task.id} FOR UPDATE`);
    starting = startFocus(db, { actor: session(me), kind: "focus", taskId: task.id });
    starting.catch(() => undefined);
    await waitForBackend(db, "transactionid");
    await transfer.execute(sql`UPDATE tasks SET board_id = ${target.boardId},
                               column_id = ${target.columns.active} WHERE id = ${task.id}`);
  });
  expect(await starting).toMatchObject({ session: { task: { taskId: task.id } } });
  const { rows } = await db.execute<{ project_id: string }>(
    sql`SELECT project_id FROM events WHERE type = 'pomodoro.started' AND task_id = ${task.id}`,
  );
  expect(rows).toEqual([{ project_id: other }]);
});

test("pausar mientras se borra el workspace de la tarea no se bloquea: la sesión sigue sin ella", async () => {
  const board = await addBoard(db, { workspaceId, projectId });
  const task = await addTask(db, {
    workspaceId,
    boardId: board.boardId,
    columnId: board.columns.active,
  });
  const actor = session(me);
  await startFocus(db, { actor, kind: "focus", taskId: task.id });
  let pausing: Promise<unknown> = Promise.resolve();
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT 1 FROM organization WHERE id = ${workspaceId} FOR UPDATE`);
    pausing = pauseFocus(db, { actor });
    pausing.catch(() => undefined);
    await waitForBackend(db, "transactionid");
    await tx.execute(sql`DELETE FROM organization WHERE id = ${workspaceId}`);
  });
  expect(await pausing).toMatchObject({ session: { status: "paused", task: null } });
});
