// pomodoro.autocomplete.survives-pause-resume: de punta a punta, con el outbox, pg-boss y el worker
// reales. El tiempo no se espera: la sesión se mueve hacia atrás hasta dejarla a segundos de cero.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FOCUS_COMPLETE, pauseFocus, resumeFocus, startFocus } from "@foco/core";
import { sql } from "drizzle-orm";
import { passMinutes, sessionsOf } from "../../../packages/core/test/focus";
import { addBoard, addProject, addTask } from "../../../packages/core/test/work";
import { setUp, until } from "../test/support";

let s: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
  s = await setUp({ listen: true });
  await s.listening();
});
afterAll(() => s.tearDown());

const focusJobs = async () =>
  (
    (await s.db.execute(
      sql`SELECT data->>'generation' AS generation, state::text AS state, start_after::text AS at
          FROM pgboss.job WHERE name = ${FOCUS_COMPLETE} ORDER BY generation`,
    )) as unknown as { rows: { generation: string; state: string; at: string }[] }
  ).rows;

const completedEvents = async (sessionId: string) =>
  (
    (await s.db.execute(
      sql`SELECT count(*)::int AS n FROM events
          WHERE type = 'pomodoro.completed' AND payload->>'sessionId' = ${sessionId}`,
    )) as unknown as { rows: { n: number }[] }
  ).rows[0]!.n;

describe("pomodoro.autocomplete.survives-pause-resume", () => {
  test("pausar y reanudar varias veces: se completa una vez, en su instante", async () => {
    const { id: userId, actor } = await s.account("ana@foco.test");
    const started = await startFocus(s.db, { actor, kind: "focus" });
    const sessionId = started.session!.id;
    // El primer job queda para dentro de 25 minutos.
    await until(async () => (await focusJobs()).length === 1);

    await passMinutes(s.db, userId, 10);
    await pauseFocus(s.db, { actor });
    await passMinutes(s.db, userId, 45);
    await resumeFocus(s.db, { actor });
    await until(async () => (await focusJobs()).length === 2);

    // El job del segundo tramo se adelanta: llega antes de tiempo y no cierra nada.
    await passMinutes(s.db, userId, 14.95);
    await pauseFocus(s.db, { actor });
    await passMinutes(s.db, userId, 5);
    await s.db.execute(sql`UPDATE pgboss.job SET start_after = now()
                           WHERE name = ${FOCUS_COMPLETE} AND state = 'created'`);
    await until(async () => (await focusJobs()).every((job) => job.state === "completed"), 10_000);
    expect((await sessionsOf(s.db, userId))[0]?.status).toBe("paused");

    // Quedan unos 3 s: el tercer job la cierra.
    await resumeFocus(s.db, { actor });
    await until(async () => (await sessionsOf(s.db, userId))[0]?.status === "completed", 15_000);
    const [row] = await sessionsOf(s.db, userId);
    expect(row!.pauses).toHaveLength(2);
    const worked = row!.pauses.reduce(
      (left, p) => left.subtract(Temporal.Instant.from(p.pausedAt).until(p.resumedAt!)),
      Temporal.Instant.from(row!.startedAt).until(row!.endedAt!),
    );
    expect(worked.total("seconds")).toBeCloseTo(25 * 60, 3);
    // Y nadie la cierra otra vez.
    await until(async () => (await focusJobs()).every((job) => job.state === "completed"), 10_000);
    expect(await completedEvents(sessionId)).toBe(1);
    expect((await focusJobs()).map((job) => job.generation)).toEqual(["0", "2", "4"]);
  }, 60_000);

  test("un job que llega pronto se reprograma y la cierra a su hora", async () => {
    const { id: userId, actor } = await s.account("bea@foco.test");
    await startFocus(s.db, { actor, kind: "focus", minutes: 1 });
    await until(async () => (await focusJobs()).some((job) => job.state === "created"));
    await passMinutes(s.db, userId, 0.93);
    await s.db.execute(sql`UPDATE pgboss.job SET start_after = now()
                           WHERE name = ${FOCUS_COMPLETE} AND state = 'created'`);
    await until(async () => (await sessionsOf(s.db, userId))[0]?.status === "completed", 15_000);
    const [row] = await sessionsOf(s.db, userId);
    expect(Temporal.Instant.from(row!.startedAt).until(row!.endedAt!).total("seconds")).toBe(60);
  }, 60_000);
});

test("si se borra el workspace antes de programar el job, el barrido cierra la sesión", async () => {
  // Sin LISTEN, el evento se queda en el outbox: es lo que pasa con el worker parado o atrasado.
  const late = await setUp({ listen: false });
  try {
    const { id: userId, actor } = await late.account("ana@foco.test");
    const workspaceId = await late.workspace("FOC", userId, []);
    const projectId = await addProject(late.db, { workspaceId });
    const board = await addBoard(late.db, { workspaceId, projectId });
    const task = await addTask(late.db, {
      workspaceId,
      boardId: board.boardId,
      columnId: board.columns.active,
    });
    await startFocus(late.db, { actor, kind: "focus", taskId: task.id });
    await late.db.execute(sql`DELETE FROM organization WHERE id = ${workspaceId}`);
    await late.worker.sweep();
    const jobs = (await late.db.execute(
      sql`SELECT count(*)::int AS n FROM pgboss.job WHERE name = ${FOCUS_COMPLETE}`,
    )) as unknown as { rows: { n: number }[] };
    expect(jobs.rows[0]!.n).toBe(0);
    expect((await sessionsOf(late.db, userId))[0]?.status).toBe("running");

    await passMinutes(late.db, userId, 26);
    await late.worker.sweep();
    expect((await sessionsOf(late.db, userId))[0]).toMatchObject({
      status: "completed",
      minutes: 25,
      taskId: null,
    });
  } finally {
    await late.tearDown();
  }
}, 60_000);

test("varios eventos atrasados del mismo tramo programan un solo job", async () => {
  const late = await setUp({ listen: false });
  try {
    const { actor } = await late.account("ana@foco.test");
    await startFocus(late.db, { actor, kind: "focus" });
    await pauseFocus(late.db, { actor });
    await resumeFocus(late.db, { actor });
    await late.worker.drain();
    const jobs = (await late.db.execute(
      sql`SELECT data->>'generation' AS generation FROM pgboss.job WHERE name = ${FOCUS_COMPLETE}`,
    )) as unknown as { rows: { generation: string }[] };
    expect(jobs.rows).toEqual([{ generation: "2" }]);
  } finally {
    await late.tearDown();
  }
}, 60_000);
