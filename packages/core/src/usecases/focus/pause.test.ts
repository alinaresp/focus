import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { clearFocus, passMinutes, sessionsOf } from "../../../test/focus";
import { session } from "../../../test/invitations";
import type { Actor } from "../../auth/can";
import { pauseFocus } from "./pause";
import { resumeFocus } from "./resume";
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

describe("adv.pomodoro.pause-without-session", () => {
  test("pausar o reanudar sin sesión: error claro y ni una fila", async () => {
    const attempt = async () => {
      const before = await eventState(db);
      for (const change of [pauseFocus, resumeFocus]) {
        await expect(change(db, { actor })).rejects.toMatchObject({
          name: "Conflict",
          reason: "no_focus_session",
        });
      }
      expect(await eventState(db)).toEqual(before);
    };
    await attempt();
    expect(await sessionsOf(db, me)).toEqual([]);
    // Tampoco con una ya cerrada, ni con la de otra cuenta.
    await startFocus(db, { actor, kind: "focus" });
    await stopFocus(db, { actor });
    await startFocus(db, { actor: session(world.people.owner), kind: "focus" });
    await attempt();
    const [closed] = await sessionsOf(db, me);
    expect(closed).toMatchObject({ status: "completed", pauses: [], timerGeneration: 0 });
  });
});

describe("pausar", () => {
  test("para el tiempo y sube la generación del temporizador", async () => {
    await startFocus(db, { actor, kind: "focus" });
    await passMinutes(db, me, 10);
    const state = await expectEmits(db, pauseFocus, { actor }, ["pomodoro.paused"]);
    expect(state.session?.status).toBe("paused");
    await passMinutes(db, me, 90);
    const [row] = await sessionsOf(db, me);
    expect(row).toMatchObject({ status: "paused", minutes: 10, timerGeneration: 1 });
    expect(row!.pauses).toHaveLength(1);
  });

  test("dos veces seguidas no abre otra pausa ni emite", async () => {
    await startFocus(db, { actor, kind: "focus" });
    await pauseFocus(db, { actor });
    const before = await eventState(db);
    expect((await pauseFocus(db, { actor })).session?.status).toBe("paused");
    expect(await eventState(db)).toEqual(before);
    expect((await sessionsOf(db, me))[0]!.pauses).toHaveLength(1);
  });

  test("una que ya llegó a cero no se pausa", async () => {
    await startFocus(db, { actor, kind: "focus" });
    await passMinutes(db, me, 26);
    await expect(pauseFocus(db, { actor })).rejects.toMatchObject({ reason: "focus_finished" });
  });

  test("quien veía otra sesión no toca la nueva", async () => {
    const old = (await startFocus(db, { actor, kind: "focus" })).session!.id;
    await stopFocus(db, { actor });
    await startFocus(db, { actor, kind: "focus" });
    for (const change of [pauseFocus, resumeFocus, stopFocus]) {
      await expect(change(db, { actor, sessionId: old })).rejects.toMatchObject({
        reason: "focus_changed",
      });
    }
    expect((await sessionsOf(db, me)).at(-1)?.status).toBe("running");
  });
});
