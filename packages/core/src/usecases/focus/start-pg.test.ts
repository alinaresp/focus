// adv.pomodoro.concurrent-start y otras carreras sobre una misma sesión, con conexiones de verdad.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { clearFocus, passMinutes, sessionsOf } from "../../../test/focus";
import { session, token } from "../../../test/invitations";
import { createPgTestDb, waitForBackend } from "../../../test/pg";
import { pgWorkspace } from "../../../test/pg-workspace";
import { addBoard, addTask } from "../../../test/work";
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
