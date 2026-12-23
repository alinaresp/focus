import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld } from "../../../test/fixtures/world";
import { clearFocus, passMinutes, sessionsOf } from "../../../test/focus";
import { session } from "../../../test/invitations";
import type { Actor } from "../../auth/can";
import { pauseFocus } from "./pause";
import { resumeFocus } from "./resume";
import { startFocus } from "./start";

let db: TestDb;
let me: string;
let actor: Actor;
beforeAll(async () => {
  db = await createTestDb();
  me = (await createWorld(db)).people.member;
  actor = session(me);
});
afterAll(() => db.close());
beforeEach(() => clearFocus(db, me));

describe("reanudar", () => {
  test("sigue donde estaba, tras una pausa más larga que la sesión", async () => {
    await startFocus(db, { actor, kind: "focus" });
    await passMinutes(db, me, 10);
    await pauseFocus(db, { actor });
    await passMinutes(db, me, 120);
    const state = await expectEmits(db, resumeFocus, { actor }, ["pomodoro.resumed"]);
    expect(state.session?.status).toBe("running");
    expect(Math.round(state.session!.elapsedMs / 60_000)).toBe(10);
    await passMinutes(db, me, 5);
    const [row] = await sessionsOf(db, me);
    expect(row).toMatchObject({ status: "running", minutes: 15, timerGeneration: 2 });
    expect(row!.pauses[0]!.resumedAt).not.toBeNull();
  });

  test("una en marcha no cambia nada", async () => {
    await startFocus(db, { actor, kind: "focus" });
    const before = await eventState(db);
    expect((await resumeFocus(db, { actor })).session?.status).toBe("running");
    expect(await eventState(db)).toEqual(before);
  });

  test("una que ya llegó a cero no se reanuda", async () => {
    await startFocus(db, { actor, kind: "focus" });
    await passMinutes(db, me, 26);
    await expect(resumeFocus(db, { actor })).rejects.toMatchObject({ reason: "focus_finished" });
  });
});
