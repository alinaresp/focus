import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { clearFocus, passMinutes, sessionsOf } from "../../../test/focus";
import { session, token } from "../../../test/invitations";
import type { Actor } from "../../auth/can";
import { events } from "../../db/schema/events";
import { pomodoroSessions, pomodoroSettings } from "../../db/schema/focus";
import { tasks } from "../../db/schema/work";
import { Conflict, Forbidden, Invalid, NotFound } from "../../errors";
import { archiveProject } from "../projects/archive";
import { unarchiveProject } from "../projects/unarchive";
import { trashTask } from "../tasks/trash";
import { startFocus } from "./start";
import { stopFocus } from "./stop";

let db: TestDb;
let world: World;
let me: string;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  me = world.people.member;
});
afterAll(() => db.close());
beforeEach(async () => {
  for (const userId of Object.values(world.people)) await clearFocus(db, userId);
});

/** `run` se rechaza y no deja ni sesión ni evento. */
async function leavesNothing(userId: string, run: () => Promise<unknown>) {
  const before = await eventState(db);
  const error = await run().then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(await sessionsOf(db, userId)).toEqual([]);
  expect(await eventState(db)).toEqual(before);
  return error;
}

describe("iniciar una sesión", () => {
  test("un foco con tarea guarda su workspace y emite por sus canales", async () => {
    const { portada } = world.work.tasks;
    const actor = token(me);
    const state = await expectEmits(
      db,
      startFocus,
      { actor, kind: "focus", taskId: `foc-${portada.number}` },
      ["pomodoro.started"],
    );
    expect(state.session).toMatchObject({
      kind: "focus",
      status: "running",
      plannedMinutes: 25,
      cycleIndex: 1,
      task: { visible: true, taskId: portada.id, key: `FOC-${portada.number}` },
    });
    expect(state.next).toEqual({ kind: "break", cycleIndex: 1, minutes: 5, longBreak: false });
    expect(state.session!.elapsedMs).toBeLessThan(5_000);
    const [row] = await sessionsOf(db, me);
    expect(row).toMatchObject({ workspaceId: world.workspaces.foc, actorClient: "cli" });
    const [event] = await db.select().from(events).where(eq(events.type, "pomodoro.started"));
    expect(event).toMatchObject({
      workspaceId: world.workspaces.foc,
      boardId: world.work.boards.tablero.boardId,
      taskId: portada.id,
      actorId: me,
      payload: { sessionId: row!.id, task: { key: `FOC-${portada.number}` } },
    });
  });

  test("sin tarea, el evento es de la cuenta: sin workspace", async () => {
    const { session: started } = await startFocus(db, {
      actor: session(me),
      kind: "focus",
      minutes: 50,
    });
    expect(started).toMatchObject({ plannedMinutes: 50, task: null });
    const all = await db.select().from(events).where(eq(events.type, "pomodoro.started"));
    const mine = all.find((e) => (e.payload as { sessionId: string }).sessionId === started!.id);
    expect(mine).toMatchObject({ workspaceId: null, projectId: null, taskId: null, actorId: me });
  });

  test("los minutos salen de los ajustes y del ciclo", async () => {
    const actor = session(me);
    await db
      .insert(pomodoroSettings)
      .values({ userId: me, focusMinutes: 40, longBreakMinutes: 20, longBreakEvery: 1 });
    try {
      expect((await startFocus(db, { actor, kind: "focus" })).session?.plannedMinutes).toBe(40);
      await passMinutes(db, me, 10);
      await stopFocus(db, { actor });
      expect((await startFocus(db, { actor, kind: "break" })).session?.plannedMinutes).toBe(20);
    } finally {
      await db.delete(pomodoroSettings);
    }
  });

  test("el ciclo se olvida tras dos horas sin sesiones", async () => {
    const actor = session(me);
    const closed = async (hoursAgo: number) => {
      await clearFocus(db, me);
      const end = Temporal.Now.instant().subtract({ minutes: Math.round(hoursAgo * 60) });
      await db.insert(pomodoroSessions).values({
        userId: me,
        kind: "focus",
        plannedMinutes: 25,
        startedAt: end.subtract({ minutes: 25 }).toString(),
        endedAt: end.toString(),
        status: "completed",
        actorClient: "web",
        cycleIndex: 2,
      });
      return (await startFocus(db, { actor, kind: "focus" })).session?.cycleIndex;
    };
    expect(await closed(1.9)).toBe(3);
    expect(await closed(2.1)).toBe(1);
  });

  test("con una sesión en marcha se rechaza; con una que ya llegó a cero, se cierra antes", async () => {
    const actor = session(me);
    await startFocus(db, { actor, kind: "focus" });
    const before = await eventState(db);
    await expect(startFocus(db, { actor, kind: "break" })).rejects.toMatchObject({
      reason: "focus_active",
    });
    expect(await eventState(db)).toEqual(before);
    // El worker estaba parado: la sesión sigue «en marcha» una hora después.
    await passMinutes(db, me, 60);
    const state = await expectEmits(db, startFocus, { actor, kind: "break" }, [
      "pomodoro.completed",
      "pomodoro.started",
    ]);
    expect(state.session).toMatchObject({ kind: "break", cycleIndex: 1 });
    const [first, second] = await sessionsOf(db, me);
    expect(first).toMatchObject({ status: "completed", minutes: 25 });
    expect(second).toMatchObject({ status: "running", kind: "break" });
  });

  test("adv.pomodoro.archived-project: una tarea de un proyecto archivado se rechaza", async () => {
    const owner = session(world.people.owner);
    const { portada } = world.work.tasks;
    await archiveProject(db, { actor: owner, projectId: world.resources.project });
    try {
      const error = await leavesNothing(me, () =>
        startFocus(db, { actor: token(me), kind: "focus", taskId: portada.id }),
      );
      expect(error).toBeInstanceOf(Conflict);
      expect((error as Conflict).reason).toBe("project_archived");
      // Sin acceso a la tarea no se dice que esté archivada.
      await expect(
        startFocus(db, {
          actor: session(world.people.outsider),
          kind: "focus",
          taskId: portada.id,
        }),
      ).rejects.toBeInstanceOf(NotFound);
    } finally {
      await unarchiveProject(db, { actor: owner, projectId: world.resources.project });
    }
    const state = await startFocus(db, { actor: token(me), kind: "focus", taskId: portada.id });
    expect(state.session?.task).toMatchObject({ taskId: portada.id });
  });

  test("una tarea en la papelera se rechaza", async () => {
    const { anuncio } = world.work.tasks;
    const owner = session(world.people.owner);
    await trashTask(db, { actor: owner, taskId: anuncio.id });
    const error = await leavesNothing(world.people.owner, () =>
      startFocus(db, { actor: owner, kind: "focus", taskId: anuncio.id }),
    );
    expect(error).toBeInstanceOf(Conflict);
    await db.update(tasks).set({ deletedAt: null }).where(eq(tasks.id, anuncio.id));
  });

  test("el sistema no tiene foco propio y un token necesita el scope pomodoro", async () => {
    await expect(
      startFocus(db, { actor: { via: "system" }, kind: "focus" }),
    ).rejects.toBeInstanceOf(Forbidden);
    const reader = { ...token(me), scopes: ["read", "write"] } as Actor;
    const error = await leavesNothing(me, () => startFocus(db, { actor: reader, kind: "focus" }));
    expect(error).toBeInstanceOf(Forbidden);
  });
});

describe("pomodoro.break-never-linked-to-task", () => {
  test("iniciar un descanso con tarea se rechaza", async () => {
    const taskId = world.work.tasks.portada.id;
    const error = await leavesNothing(me, () =>
      startFocus(db, { actor: session(me), kind: "break", taskId }),
    );
    expect(error).toMatchObject({ name: "Invalid", reason: "break_with_task" });
  });
});

describe("adv.pomodoro.negative-duration", () => {
  test.each([-25, -1, 0, 0.5, 181, 10_000, Number.NaN, Number.POSITIVE_INFINITY])(
    "%p minutos se rechazan",
    async (minutes) => {
      const error = await leavesNothing(me, () =>
        startFocus(db, { actor: session(me), kind: "focus", minutes }),
      );
      expect(error).toBeInstanceOf(Invalid);
    },
  );

  test("los límites valen", async () => {
    for (const minutes of [1, 180]) {
      await clearFocus(db, me);
      const state = await startFocus(db, { actor: session(me), kind: "focus", minutes });
      expect(state.session?.plannedMinutes).toBe(minutes);
    }
  });
});

describe("adv.pomodoro.task-without-access", () => {
  test("una tarea de otro workspace, fuera de los grants o inexistente no existe", async () => {
    const { portada, nomina } = world.work.tasks;
    const attempts: [string, string][] = [
      [world.people.outsider, portada.id],
      [world.people.outsider, `FOC-${portada.number}`],
      [world.people.guestView, nomina.id],
      [me, crypto.randomUUID()],
      [me, "FOC-99999"],
      [me, "' OR 1=1 --"],
    ];
    for (const [userId, taskId] of attempts) {
      const error = await leavesNothing(userId, () =>
        startFocus(db, { actor: session(userId), kind: "focus", taskId }),
      );
      expect(error).toBeInstanceOf(NotFound);
    }
  });

  test("un guest que solo la ve sí puede ligarla", async () => {
    const { texto } = world.work.tasks;
    const actor = session(world.people.guestView);
    const state = await startFocus(db, { actor, kind: "focus", taskId: texto.id });
    expect(state.session?.task).toMatchObject({ visible: true, taskId: texto.id });
  });

  test("un token de solo pomodoro no liga tareas: le falta el scope, exista o no la tarea", async () => {
    const actor = { ...token(me), scopes: ["pomodoro"] } as Actor;
    for (const taskId of [world.work.tasks.portada.id, crypto.randomUUID()]) {
      const error = await leavesNothing(me, () => startFocus(db, { actor, kind: "focus", taskId }));
      expect(error).toMatchObject({ name: "Forbidden", action: "task.read" });
    }
  });
});
