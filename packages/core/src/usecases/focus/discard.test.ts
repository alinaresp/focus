import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld } from "../../../test/fixtures/world";
import { clearFocus, passMinutes, sessionsOf } from "../../../test/focus";
import { session } from "../../../test/invitations";
import type { Actor } from "../../auth/can";
import { discardFocus } from "./discard";
import { pauseFocus } from "./pause";
import { startFocus } from "./start";
import { stopFocus } from "./stop";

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

test("descartar anula la sesión, también en pausa, y no cuenta en el ciclo", async () => {
  for (const paused of [false, true]) {
    await startFocus(db, { actor, kind: "focus" });
    await passMinutes(db, me, 10);
    if (paused) await pauseFocus(db, { actor });
    const state = await expectEmits(db, discardFocus, { actor }, ["pomodoro.abandoned"]);
    expect(state.session).toBeNull();
    expect(state.next).toMatchObject({ kind: "focus", cycleIndex: 1 });
  }
  expect((await sessionsOf(db, me)).map((s) => s.status)).toEqual(["abandoned", "abandoned"]);
});

test("descartar tarde un foco del ciclo no lo reinicia", async () => {
  await startFocus(db, { actor, kind: "focus" });
  await passMinutes(db, me, 10);
  await stopFocus(db, { actor });
  expect((await startFocus(db, { actor, kind: "focus" })).session?.cycleIndex).toBe(2);
  await pauseFocus(db, { actor });
  // Tres horas en pausa: el primero acabó hace más de dos, pero nunca hubo dos sin sesión.
  await db.execute(sql`UPDATE pomodoro_sessions SET started_at = started_at - interval '3 hours',
                       ended_at = ended_at - interval '3 hours' WHERE status = 'completed'`);
  await passMinutes(db, me, 180);
  const state = await discardFocus(db, { actor });
  expect(state.next).toMatchObject({ kind: "focus", cycleIndex: 2 });
});

test("una que ya llegó a cero está completada: no se descarta", async () => {
  await startFocus(db, { actor, kind: "focus" });
  await passMinutes(db, me, 25);
  await expect(discardFocus(db, { actor })).rejects.toMatchObject({ reason: "focus_finished" });
});

test("sin sesión, error claro", async () => {
  await expect(discardFocus(db, { actor })).rejects.toMatchObject({ reason: "no_focus_session" });
});
