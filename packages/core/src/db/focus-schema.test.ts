// Esquema de foco (F2-T01): lo que la base impide aunque un caso de uso se equivoque o alguien
// escriba filas a mano. Sobre la migración real en PGlite; cada caso se deshace al terminar.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { createTestDb, pgFailure, SQLSTATE, type PgFailure, type TestDb } from "../../test/db";
import { createWorld, type World } from "../../test/fixtures/world";
import { user } from "./schema/auth";
import { pomodoroPauses, pomodoroSessions, pomodoroSettings } from "./schema/focus";
import { tasks } from "./schema/work";

let db: TestDb;
let world: World;

beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

/** Ejecuta `run` en una transacción que se deshace siempre. */
async function rolledBack(run: (tx: TestDb) => Promise<unknown>): Promise<void> {
  const rollback = new Error("rollback");
  await db
    .transaction(async (tx) => {
      await run(tx as unknown as TestDb);
      throw rollback;
    })
    .catch((error: unknown) => {
      if (error !== rollback) throw error;
    });
}
const failureOf = (run: (tx: TestDb) => Promise<unknown>): Promise<PgFailure | undefined> =>
  pgFailure(() => rolledBack(run));

const checkFailure = (constraint: string) => ({ code: SQLSTATE.checkViolation, constraint });
const at = (time: string) => `2027-01-04T${time}:00Z`;

type SessionInput = Partial<typeof pomodoroSessions.$inferInsert>;

async function addSession(tx: TestDb, input: SessionInput = {}): Promise<string> {
  const [row] = await tx
    .insert(pomodoroSessions)
    .values({
      userId: world.people.member,
      kind: "focus",
      plannedMinutes: 25,
      startedAt: at("09:00"),
      actorClient: "web",
      cycleIndex: 1,
      ...input,
    })
    .returning({ id: pomodoroSessions.id });
  return row!.id;
}

const onTask = () => ({
  taskId: world.work.tasks.portada.id,
  workspaceId: world.workspaces.foc,
});

describe("pomodoro.break-never-linked-to-task (base)", () => {
  test("un descanso con tarea se rechaza; un foco con ella, no", async () => {
    expect(await failureOf((tx) => addSession(tx, { kind: "break", ...onTask() }))).toEqual(
      checkFailure("pomodoro_sessions_break_without_task"),
    );
    expect(await failureOf((tx) => addSession(tx, onTask()))).toBeUndefined();
    expect(
      await failureOf((tx) => addSession(tx, { kind: "break", cycleIndex: 0 })),
    ).toBeUndefined();
  });

  test("un foco con tarea no puede pasar a descanso, ni un descanso recibir una tarea", async () => {
    const wrong = checkFailure("pomodoro_sessions_break_without_task");
    expect(
      await failureOf(async (tx) => {
        const id = await addSession(tx, onTask());
        await tx.update(pomodoroSessions).set({ kind: "break" }).where(eq(pomodoroSessions.id, id));
      }),
    ).toEqual(wrong);
    expect(
      await failureOf(async (tx) => {
        const id = await addSession(tx, { kind: "break" });
        await tx.update(pomodoroSessions).set(onTask()).where(eq(pomodoroSessions.id, id));
      }),
    ).toEqual(wrong);
  });
});

describe("adv.pomodoro.tampered-pause-rows", () => {
  type Pause = [pausedAt: string, resumedAt: string | null];
  const OVERLAP = { code: SQLSTATE.exclusionViolation, constraint: "pomodoro_pauses_no_overlap" };

  const pausesFailure = (...pauses: Pause[]) =>
    failureOf(async (tx) => {
      const sessionId = await addSession(tx);
      for (const [pausedAt, resumedAt] of pauses) {
        await tx.insert(pomodoroPauses).values({
          sessionId,
          pausedAt: at(pausedAt),
          resumedAt: resumedAt === null ? null : at(resumedAt),
        });
      }
    });

  test("una pausa que acaba antes de empezar se rechaza", async () => {
    expect(await pausesFailure(["09:10", "09:05"])).toEqual(
      checkFailure("pomodoro_pauses_ends_after_start"),
    );
  });

  const overlapping: [string, Pause[]][] = [
    [
      "a medias",
      [
        ["09:05", "09:10"],
        ["09:08", "09:12"],
      ],
    ],
    [
      "una dentro de otra",
      [
        ["09:05", "09:15"],
        ["09:08", "09:10"],
      ],
    ],
    [
      "idénticas",
      [
        ["09:05", "09:10"],
        ["09:05", "09:10"],
      ],
    ],
    [
      "dos abiertas",
      [
        ["09:05", null],
        ["09:10", null],
      ],
    ],
    [
      "una cerrada dentro de una abierta",
      [
        ["09:05", null],
        ["09:10", "09:12"],
      ],
    ],
  ];
  test.each(overlapping)("dos pausas solapadas se rechazan: %s", async (_name, pauses) => {
    expect(await pausesFailure(...pauses)).toEqual(OVERLAP);
  });

  test("alargar una pausa hasta la siguiente se rechaza", async () => {
    expect(
      await failureOf(async (tx) => {
        const sessionId = await addSession(tx);
        const [first] = await tx
          .insert(pomodoroPauses)
          .values([
            { sessionId, pausedAt: at("09:05"), resumedAt: at("09:06") },
            { sessionId, pausedAt: at("09:10"), resumedAt: at("09:12") },
          ])
          .returning({ id: pomodoroPauses.id });
        await tx
          .update(pomodoroPauses)
          .set({ resumedAt: at("09:11") })
          .where(eq(pomodoroPauses.id, first!.id));
      }),
    ).toEqual(OVERLAP);
  });

  test("pausar justo al reanudar vale, y las de otra sesión no estorban", async () => {
    expect(await pausesFailure(["09:05", "09:10"], ["09:10", null])).toBeUndefined();
    expect(
      await failureOf(async (tx) => {
        const mine = await addSession(tx);
        const theirs = await addSession(tx, { userId: world.people.owner });
        await tx.insert(pomodoroPauses).values([
          { sessionId: mine, pausedAt: at("09:05") },
          { sessionId: theirs, pausedAt: at("09:05") },
        ]);
      }),
    ).toBeUndefined();
  });
});

describe("sesiones de foco (base)", () => {
  const SINGLE = {
    code: SQLSTATE.uniqueViolation,
    constraint: "pomodoro_sessions_single_active",
  };

  test("una sola sesión activa por cuenta, en marcha o en pausa; las cerradas no cuentan", async () => {
    for (const status of ["running", "paused"] as const) {
      expect(
        await failureOf(async (tx) => {
          await addSession(tx, { status });
          await addSession(tx, { kind: "break" });
        }),
      ).toEqual(SINGLE);
    }
    expect(
      await failureOf(async (tx) => {
        await addSession(tx, { status: "completed", endedAt: at("09:25") });
        await addSession(tx, { status: "abandoned", endedAt: at("09:25") });
        await addSession(tx);
        await addSession(tx, { userId: world.people.owner });
      }),
    ).toBeUndefined();
  });

  const invalid: [string, SessionInput, string][] = [
    ["tipo desconocido", { kind: "siesta" }, "pomodoro_sessions_kind_valid"],
    ["cliente desconocido", { actorClient: "nevera" }, "pomodoro_sessions_actor_client_valid"],
    ["0 minutos", { plannedMinutes: 0 }, "pomodoro_sessions_planned_minutes_valid"],
    ["minutos negativos", { plannedMinutes: -5 }, "pomodoro_sessions_planned_minutes_valid"],
    ["10.000 minutos", { plannedMinutes: 10_000 }, "pomodoro_sessions_planned_minutes_valid"],
    ["cerrada sin fin", { status: "completed" }, "pomodoro_sessions_ended_when_closed"],
    ["en marcha con fin", { endedAt: at("09:25") }, "pomodoro_sessions_ended_when_closed"],
    [
      "acaba antes de empezar",
      { status: "completed", endedAt: at("08:59") },
      "pomodoro_sessions_ends_after_start",
    ],
    ["un foco con ciclo 0", { cycleIndex: 0 }, "pomodoro_sessions_counters_valid"],
    [
      "un descanso con ciclo negativo",
      { kind: "break", cycleIndex: -1 },
      "pomodoro_sessions_counters_valid",
    ],
    ["generación negativa", { timerGeneration: -1 }, "pomodoro_sessions_counters_valid"],
  ];
  test.each(invalid)("se rechaza: %s", async (_name, input, constraint) => {
    expect(await failureOf((tx) => addSession(tx, input))).toEqual(checkFailure(constraint));
  });

  test("un estado desconocido se rechaza", async () => {
    const failure = await failureOf((tx) =>
      addSession(tx, { status: "zzz", endedAt: at("09:25") }),
    );
    expect(failure).toEqual(checkFailure("pomodoro_sessions_status_valid"));
  });

  test("la tarea va siempre con su workspace, nunca con otro ni sin él", async () => {
    const { taskId } = onTask();
    expect(
      await failureOf((tx) => addSession(tx, { taskId, workspaceId: world.workspaces.otr })),
    ).toEqual({
      code: SQLSTATE.foreignKeyViolation,
      constraint: "pomodoro_sessions_task_workspace_fk",
    });
    const alone = checkFailure("pomodoro_sessions_task_with_workspace");
    expect(await failureOf((tx) => addSession(tx, { taskId }))).toEqual(alone);
    expect(await failureOf((tx) => addSession(tx, { workspaceId: world.workspaces.foc }))).toEqual(
      alone,
    );
  });

  test("purgar la tarea conserva la sesión y sus minutos, sin tarea ni workspace", async () => {
    await rolledBack(async (tx) => {
      const id = await addSession(tx, { ...onTask(), status: "completed", endedAt: at("09:25") });
      await tx.delete(tasks).where(eq(tasks.parentId, onTask().taskId));
      await tx.delete(tasks).where(eq(tasks.id, onTask().taskId));
      const [row] = await tx.select().from(pomodoroSessions).where(eq(pomodoroSessions.id, id));
      expect(row).toMatchObject({ taskId: null, workspaceId: null, plannedMinutes: 25 });
    });
  });

  test("borrar la cuenta borra sus ajustes, sesiones y pausas", async () => {
    await rolledBack(async (tx) => {
      const [account] = await tx
        .insert(user)
        .values({ name: "Fugaz", email: "fugaz@foco.test", handle: "fugaz" })
        .returning({ id: user.id });
      const userId = account!.id;
      await tx.insert(pomodoroSettings).values({ userId });
      const sessionId = await addSession(tx, { userId });
      await tx.insert(pomodoroPauses).values({ sessionId });
      await tx.delete(user).where(eq(user.id, userId));
      const { rows } = await tx.execute<{ n: number }>(
        sql`SELECT (SELECT count(*) FROM pomodoro_settings)::int
              + (SELECT count(*) FROM pomodoro_sessions)::int
              + (SELECT count(*) FROM pomodoro_pauses)::int AS n`,
      );
      expect(rows[0]?.n).toBe(0);
    });
  });
});

describe("ajustes de foco (base)", () => {
  const settingsFailure = (input: Partial<typeof pomodoroSettings.$inferInsert>) =>
    failureOf((tx) =>
      tx.insert(pomodoroSettings).values({ userId: world.people.member, ...input }),
    );

  test("los valores iniciales son 25/5/15 y descanso largo cada 4", async () => {
    await rolledBack(async (tx) => {
      const [row] = await tx
        .insert(pomodoroSettings)
        .values({ userId: world.people.member })
        .returning();
      expect(row).toEqual({
        userId: world.people.member,
        focusMinutes: 25,
        shortBreakMinutes: 5,
        longBreakMinutes: 15,
        longBreakEvery: 4,
        autoStartBreak: false,
        autoStartFocus: false,
        sound: true,
      });
    });
  });

  test("fuera de límites se rechazan", async () => {
    const minutes = checkFailure("pomodoro_settings_minutes_valid");
    for (const field of ["focusMinutes", "shortBreakMinutes", "longBreakMinutes"] as const) {
      for (const value of [0, -1, 181]) {
        expect(await settingsFailure({ [field]: value })).toEqual(minutes);
      }
      for (const value of [1, 180]) {
        expect(await settingsFailure({ [field]: value })).toBeUndefined();
      }
    }
    for (const value of [0, 13]) {
      expect(await settingsFailure({ longBreakEvery: value })).toEqual(
        checkFailure("pomodoro_settings_long_break_every_valid"),
      );
    }
  });
});
