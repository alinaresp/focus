import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { clearFocus, passMinutes, sessionsOf } from "../../../test/focus";
import { session } from "../../../test/invitations";
import { member } from "../../db/schema/auth";
import { events } from "../../db/schema/events";
import { pomodoroSettings } from "../../db/schema/focus";
import { archiveProject } from "../projects/archive";
import { trashTask } from "../tasks/trash";
import { completeFocus } from "./complete";
import { discardFocus } from "./discard";
import { pauseFocus } from "./pause";
import { resumeFocus } from "./resume";
import { startFocus } from "./start";
import { stopFocus } from "./stop";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());
beforeEach(async () => {
  await db.delete(pomodoroSettings);
  for (const userId of Object.values(world.people)) await clearFocus(db, userId);
});

const auto = (userId: string, settings: { autoStartBreak?: boolean; autoStartFocus?: boolean }) =>
  db.insert(pomodoroSettings).values({ userId, ...settings });

/** Lo que hace el job cuando la sesión activa llega a cero, `late` minutos después. */
async function reachZero(userId: string, late = 0) {
  const active = (await sessionsOf(db, userId)).at(-1)!;
  await passMinutes(db, userId, active.plannedMinutes + late);
  return completeFocus(db, { sessionId: active.id, generation: active.timerGeneration });
}

describe("cerrar una sesión que llegó a cero", () => {
  test("termina en su instante y el evento es del sistema, con la cuenta", async () => {
    const me = world.people.member;
    const { session: started } = await startFocus(db, { actor: session(me), kind: "focus" });
    await passMinutes(db, me, 40);
    const input = { sessionId: started!.id, generation: 0 };
    const outcome = await expectEmits(db, completeFocus, input, ["pomodoro.completed"]);
    expect(outcome).toEqual({ completed: true, retryAt: null });
    const [row] = await sessionsOf(db, me);
    expect(row).toMatchObject({ status: "completed", minutes: 25 });
    expect(Temporal.Instant.from(row!.startedAt).until(row!.endedAt!).total("minutes")).toBe(25);
    const [event] = await db.select().from(events).where(eq(events.type, "pomodoro.completed"));
    expect(event).toMatchObject({ actorId: me, actorClient: "system" });
    // El mismo job otra vez (un reintento) no hace nada.
    const before = await eventState(db);
    expect(await completeFocus(db, input)).toEqual({ completed: false, retryAt: null });
    expect(await eventState(db)).toEqual(before);
  });

  test("uno adelantado no la cierra: dice cuándo volver", async () => {
    const me = world.people.member;
    const { session: started } = await startFocus(db, { actor: session(me), kind: "focus" });
    const outcome = await completeFocus(db, { sessionId: started!.id, generation: 0 });
    expect(outcome.completed).toBe(false);
    const wait = Temporal.Instant.from(started!.startedAt).until(outcome.retryAt!);
    expect(Math.round(wait.total("minutes"))).toBe(25);
  });

  test("uno de antes de una pausa no cierra la sesión, en pausa ni reanudada", async () => {
    const me = world.people.member;
    const actor = session(me);
    const { session: started } = await startFocus(db, { actor, kind: "focus" });
    const old = { sessionId: started!.id, generation: 0 };
    await pauseFocus(db, { actor });
    await passMinutes(db, me, 60);
    expect(await completeFocus(db, old)).toEqual({ completed: false, retryAt: null });
    await resumeFocus(db, { actor });
    await passMinutes(db, me, 30);
    expect(await completeFocus(db, old)).toEqual({ completed: false, retryAt: null });
    expect((await sessionsOf(db, me))[0]?.status).toBe("running");
    expect((await completeFocus(db, { ...old, generation: 2 })).completed).toBe(true);
  });

  test("uno de una sesión descartada no toca la siguiente", async () => {
    const me = world.people.member;
    const actor = session(me);
    const { session: first } = await startFocus(db, { actor, kind: "focus" });
    await discardFocus(db, { actor });
    await startFocus(db, { actor, kind: "focus" });
    await passMinutes(db, me, 30);
    const outcome = await completeFocus(db, { sessionId: first!.id, generation: 0 });
    expect(outcome.completed).toBe(false);
    expect((await sessionsOf(db, me)).map((s) => s.status).toSorted()).toEqual([
      "abandoned",
      "running",
    ]);
  });
});

describe("inicio automático", () => {
  test("desactivado, no inicia nada", async () => {
    const me = world.people.member;
    await startFocus(db, { actor: session(me), kind: "focus" });
    await reachZero(me);
    expect(await sessionsOf(db, me)).toHaveLength(1);
  });

  test("tras el foco, el descanso; tras el descanso, el foco con la misma tarea", async () => {
    const me = world.people.member;
    await auto(me, { autoStartBreak: true, autoStartFocus: true });
    const taskId = world.work.tasks.portada.id;
    await startFocus(db, { actor: session(me), kind: "focus", taskId, minutes: 50 });
    await reachZero(me);
    await reachZero(me);
    const all = await sessionsOf(db, me);
    const seen = all.map((s) => `${s.kind} ${s.cycleIndex} ${s.plannedMinutes} ${s.actorClient}`);
    expect(seen.toSorted()).toEqual(["break 1 5 system", "focus 1 50 web", "focus 2 25 system"]);
    expect(all.find((s) => s.cycleIndex === 2)).toMatchObject({
      taskId,
      workspaceId: world.workspaces.foc,
      status: "running",
    });
    expect(all.find((s) => s.kind === "break")).toMatchObject({ taskId: null, workspaceId: null });
  });

  test("cada ajuste vale para lo suyo", async () => {
    const me = world.people.member;
    await auto(me, { autoStartFocus: true });
    await startFocus(db, { actor: session(me), kind: "focus" });
    await reachZero(me);
    expect(await sessionsOf(db, me)).toHaveLength(1);
    await startFocus(db, { actor: session(me), kind: "break" });
    await reachZero(me);
    expect((await sessionsOf(db, me)).filter((s) => s.status === "running")).toMatchObject([
      { kind: "focus", taskId: null },
    ]);
  });

  test("detener un foco inicia el descanso; detener el descanso es saltárselo", async () => {
    const me = world.people.member;
    const actor = session(me);
    await auto(me, { autoStartBreak: true, autoStartFocus: true });
    await startFocus(db, { actor, kind: "focus" });
    await passMinutes(db, me, 10);
    const state = await expectEmits(db, stopFocus, { actor }, [
      "pomodoro.completed",
      "pomodoro.started",
    ]);
    expect(state.session).toMatchObject({ kind: "break", status: "running" });
    expect((await stopFocus(db, { actor })).session).toBeNull();
  });

  test("detener uno que llegó a cero hace rato también inicia el descanso, desde ahora", async () => {
    const me = world.people.member;
    const actor = session(me);
    await auto(me, { autoStartBreak: true });
    await startFocus(db, { actor, kind: "focus" });
    await passMinutes(db, me, 40);
    const { session: next } = await stopFocus(db, { actor });
    expect(next?.kind).toBe("break");
    expect(next!.elapsedMs).toBeLessThan(5_000);
    const [focus, rest] = await sessionsOf(db, me);
    expect(focus?.minutes).toBe(25);
    const idle = Temporal.Instant.from(focus!.endedAt!).until(rest!.startedAt);
    expect(Math.round(idle.total("minutes"))).toBe(15);
  });

  test("descartar no inicia nada", async () => {
    const me = world.people.member;
    const actor = session(me);
    await auto(me, { autoStartBreak: true, autoStartFocus: true });
    await startFocus(db, { actor, kind: "focus" });
    expect((await discardFocus(db, { actor })).session).toBeNull();
  });

  test("con el worker parado más de un minuto no se inicia nada", async () => {
    const me = world.people.member;
    await auto(me, { autoStartBreak: true });
    await startFocus(db, { actor: session(me), kind: "focus" });
    expect((await reachZero(me, 2)).completed).toBe(true);
    expect(await sessionsOf(db, me)).toHaveLength(1);
  });

  test("sin acceso ya a la tarea, o en la papelera o archivada, el siguiente foco va sin ella", async () => {
    const cases: [string, string, () => Promise<unknown>][] = [
      [
        world.people.guestView,
        world.work.tasks.texto.id,
        () =>
          db
            .delete(member)
            .where(
              and(
                eq(member.userId, world.people.guestView),
                eq(member.organizationId, world.workspaces.foc),
              ),
            ),
      ],
      [
        world.people.owner,
        world.work.tasks.anuncio.id,
        () =>
          trashTask(db, {
            actor: session(world.people.owner),
            taskId: world.work.tasks.anuncio.id,
          }),
      ],
      [
        world.people.admin,
        world.work.tasks.portada.id,
        () =>
          archiveProject(db, {
            actor: session(world.people.owner),
            projectId: world.resources.project,
          }),
      ],
    ];
    for (const [userId, taskId, lose] of cases) {
      await auto(userId, { autoStartBreak: true, autoStartFocus: true });
      await startFocus(db, { actor: session(userId), kind: "focus", taskId });
      await reachZero(userId);
      await lose();
      await reachZero(userId);
      const [running] = (await sessionsOf(db, userId)).filter((s) => s.status === "running");
      expect(running).toMatchObject({ kind: "focus", cycleIndex: 2, taskId: null });
    }
  });
});
