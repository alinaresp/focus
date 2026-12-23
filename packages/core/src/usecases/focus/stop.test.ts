import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { clearFocus, passMinutes, sessionsOf } from "../../../test/focus";
import { session } from "../../../test/invitations";
import type { Actor } from "../../auth/can";
import { discardFocus } from "./discard";
import { pauseFocus } from "./pause";
import { startFocus } from "./start";
import { stopFocus } from "./stop";

let db: TestDb;
let world: World;
let me: string;
let actor: Actor;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  me = world.people.member;
  actor = session(me);
});
afterAll(() => db.close());
beforeEach(() => clearFocus(db, me));

describe("pomodoro.stop-counts-discard-does-not", () => {
  test("10 min detenidos + 5 min y 20 en pausa sin reanudar + una descartada = 15 min", async () => {
    const taskId = world.work.tasks.portada.id;
    const start = () => startFocus(db, { actor, kind: "focus", taskId });

    await start();
    await passMinutes(db, me, 10);
    const state = await expectEmits(db, stopFocus, { actor }, ["pomodoro.completed"]);
    expect(state.session).toBeNull();
    expect(state.next).toMatchObject({ kind: "break", cycleIndex: 1 });

    await start();
    await passMinutes(db, me, 5);
    await pauseFocus(db, { actor });
    await passMinutes(db, me, 20);
    await stopFocus(db, { actor });

    await start();
    await passMinutes(db, me, 8);
    await discardFocus(db, { actor });

    const sessions = await sessionsOf(db, me);
    // Moverlas en el tiempo cambia su orden: se comparan sin él.
    expect(sessions.map((s) => `${s.status} ${s.minutes}`).toSorted()).toEqual([
      "abandoned 8",
      "completed 10",
      "completed 5",
    ]);
    const counted = sessions.filter((s) => s.status === "completed");
    expect(counted.reduce((sum, s) => sum + s.minutes, 0)).toBe(15);
    expect(counted.every((s) => s.taskId === taskId)).toBe(true);
  });
});

test("detener una que ya llegó a cero la cierra en ese instante, no ahora", async () => {
  await startFocus(db, { actor, kind: "focus" });
  await passMinutes(db, me, 300);
  await stopFocus(db, { actor });
  const [row] = await sessionsOf(db, me);
  const took = Temporal.Instant.from(row!.startedAt).until(row!.endedAt!);
  expect(took.total("minutes")).toBe(25);
});

test("sin sesión, error claro", async () => {
  await expect(stopFocus(db, { actor })).rejects.toMatchObject({ reason: "no_focus_session" });
});
