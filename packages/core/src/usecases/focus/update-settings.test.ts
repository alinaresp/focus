import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { clearFocus } from "../../../test/focus";
import { session } from "../../../test/invitations";
import { pomodoroSettings } from "../../db/schema/focus";
import type { FocusSettingsChange } from "../../focus/values";
import { getFocusSettings } from "./settings";
import { startFocus } from "./start";
import { focusStatus } from "./status";
import { updateFocusSettings } from "./update-settings";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());
beforeEach(() => db.delete(pomodoroSettings));

test("cambia solo lo que llega, y repetirlo no emite nada", async () => {
  const actor = session(world.people.member);
  await updateFocusSettings(db, { actor, changes: { focusMinutes: 50, sound: false } });
  const input = { actor, changes: { focusMinutes: 50, autoStartBreak: true } };
  const settings = await expectEmits(db, updateFocusSettings, input, ["pomodoro.settings_changed"]);
  expect(settings).toMatchObject({ focusMinutes: 50, sound: false, autoStartBreak: true });
  expect(await getFocusSettings(db, { actor })).toEqual(settings);
  const before = await eventState(db);
  expect(await updateFocusSettings(db, input)).toEqual(settings);
  expect(await updateFocusSettings(db, { actor, changes: {} })).toEqual(settings);
  expect(await eventState(db)).toEqual(before);
});

test("valen desde la siguiente sesión: la activa conserva sus minutos", async () => {
  const me = world.people.member;
  const actor = session(me);
  await startFocus(db, { actor, kind: "focus" });
  await updateFocusSettings(db, { actor, changes: { focusMinutes: 50, shortBreakMinutes: 10 } });
  const state = await focusStatus(db, { actor });
  expect(state.session?.plannedMinutes).toBe(25);
  expect(state.next).toMatchObject({ kind: "break", minutes: 10 });
  await clearFocus(db, me);
});

describe("adv.pomodoro.settings-tampering", () => {
  test("fuera de rango, de otro tipo o con campos de más: rechazados y sin una sola fila", async () => {
    const actor = session(world.people.member);
    const before = await eventState(db);
    const bad: unknown[] = [
      { focusMinutes: 0 },
      { focusMinutes: -5 },
      { focusMinutes: 181 },
      { shortBreakMinutes: 10_000 },
      { longBreakMinutes: 1.5 },
      { longBreakMinutes: "15" },
      { longBreakEvery: 0 },
      { longBreakEvery: 13 },
      { focusMinutes: Number.NaN },
      { focusMinutes: null },
      { autoStartBreak: "no" },
      { sound: 1 },
      { focusMinutes: 30, userId: world.people.owner },
      { user_id: world.people.owner },
      null,
      [],
    ];
    for (const changes of bad) {
      const input = { actor, changes: changes as FocusSettingsChange };
      await expect(updateFocusSettings(db, input)).rejects.toMatchObject({
        name: "Invalid",
        reason: "settings_invalid",
      });
    }
    expect(await eventState(db)).toEqual(before);
    expect(await db.select().from(pomodoroSettings)).toEqual([]);
  });

  test("otra cuenta en la entrada no cambia nada suyo", async () => {
    const { member, owner } = world.people;
    const input = { actor: session(member), userId: owner, changes: { focusMinutes: 90 } };
    await updateFocusSettings(db, input);
    expect(await db.select().from(pomodoroSettings)).toMatchObject([{ userId: member }]);
  });

  test("el sistema no tiene ajustes", async () => {
    const input = { actor: { via: "system" as const }, changes: { focusMinutes: 90 } };
    await expect(updateFocusSettings(db, input)).rejects.toMatchObject({ name: "Forbidden" });
  });
});
