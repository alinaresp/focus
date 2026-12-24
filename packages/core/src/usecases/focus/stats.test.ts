import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { addSession, clearFocus } from "../../../test/focus";
import { session, token } from "../../../test/invitations";
import type { Actor } from "../../auth/can";
import { member, user } from "../../db/schema/auth";
import { tasks } from "../../db/schema/work";
import { getTask } from "../tasks/get";
import { exportFocus } from "./export";
import { focusStats } from "./stats";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());
beforeEach(async () => {
  for (const userId of Object.values(world.people)) await clearFocus(db, userId);
});

const MIN = 60_000;
const january = { from: "2026-01-01", to: "2026-01-31" };
const setZone = (userId: string, timezone: string) =>
  db.update(user).set({ timezone }).where(eq(user.id, userId));

describe("estadísticas de la cuenta", () => {
  test("minutos reales por día y por tarea; ni descansos, ni descartadas, ni activas", async () => {
    const me = world.people.member;
    const { portada, texto } = world.work.tasks;
    await setZone(me, "UTC");
    await addSession(db, me, { at: "2026-01-05T10:00:00Z", minutes: 25, taskId: portada.id });
    await addSession(db, me, {
      at: "2026-01-05T12:00:00Z",
      minutes: 30,
      taskId: portada.id,
      pauses: [
        ["2026-01-05T12:05:00Z", "2026-01-05T12:10:00Z"],
        // Detenida en pausa: la pausa abierta llega hasta el final.
        ["2026-01-05T12:20:00Z", null],
      ],
    });
    await addSession(db, me, { at: "2026-01-07T10:00:00Z", minutes: 50, taskId: texto.id });
    await addSession(db, me, { at: "2026-01-07T12:00:00Z", minutes: 10 });
    await addSession(db, me, { at: "2026-01-07T13:00:00Z", minutes: 5, kind: "break" });
    await addSession(db, me, { at: "2026-01-07T14:00:00Z", minutes: 20, status: "abandoned" });
    await addSession(db, me, { at: "2026-02-01T00:00:00Z", minutes: 20 });

    const stats = await focusStats(db, { actor: session(me), ...january });
    expect(stats).toMatchObject({ ...january, timeZone: "UTC", ms: 100 * MIN, sessions: 4 });
    expect(stats.days).toHaveLength(31);
    expect(stats.days.filter((day) => day.sessions > 0)).toEqual([
      { date: "2026-01-05", ms: 40 * MIN, sessions: 2 },
      { date: "2026-01-07", ms: 60 * MIN, sessions: 2 },
    ]);
    expect(stats.tasks).toMatchObject([
      { task: { visible: true, taskId: texto.id }, ms: 50 * MIN, sessions: 1 },
      { task: { visible: true, taskId: portada.id }, ms: 40 * MIN, sessions: 2 },
      { task: null, ms: 10 * MIN, sessions: 1 },
    ]);
  });

  test("los días son los de la zona de la cuenta, también al cambiar la hora", async () => {
    const me = world.people.member;
    await setZone(me, "America/New_York");
    // El 8 de marzo de 2026 dura 23 horas allí.
    await addSession(db, me, { at: "2026-03-08T04:59:00Z", minutes: 1 });
    await addSession(db, me, { at: "2026-03-08T05:00:00Z", minutes: 2 });
    await addSession(db, me, { at: "2026-03-09T03:59:00Z", minutes: 1 });
    await addSession(db, me, { at: "2026-03-09T04:00:00Z", minutes: 4 });
    const stats = await focusStats(db, {
      actor: session(me),
      from: "2026-03-07",
      to: "2026-03-09",
    });
    expect(stats.days.map((day) => [day.date, day.ms / MIN])).toEqual([
      ["2026-03-07", 1],
      ["2026-03-08", 3],
      ["2026-03-09", 4],
    ]);
    await setZone(me, "UTC");
  });

  test("sin fechas, los últimos siete días; con una, siete desde o hasta ella", async () => {
    const actor = session(world.people.member);
    const today = Temporal.Now.plainDateISO("UTC");
    const stats = await focusStats(db, { actor });
    expect(stats.days).toHaveLength(7);
    // Por si la medianoche cae en medio.
    expect(today.until(stats.to).total("days")).toBeLessThanOrEqual(1);
    const day = await focusStats(db, { actor, days: 1 });
    expect(day.from).toBe(day.to);
    for (const days of [0, 1.5, -1, 367]) {
      await expect(focusStats(db, { actor, days })).rejects.toMatchObject({ name: "Invalid" });
    }
    expect(await focusStats(db, { actor, from: "2026-01-10" })).toMatchObject({ to: "2026-01-16" });
    expect(await focusStats(db, { actor, to: "2026-01-10" })).toMatchObject({ from: "2026-01-04" });
  });

  test("fechas imposibles, al revés o de más de un año: rechazadas", async () => {
    const actor = session(world.people.member);
    const reasonOf = (range: { from?: string; to?: string }) =>
      focusStats(db, { actor, ...range }).then(
        () => null,
        (error: { reason?: string }) => error.reason,
      );
    expect(await reasonOf({ from: "2026-02-30" })).toBe("date_invalid");
    expect(await reasonOf({ to: "ayer" })).toBe("date_invalid");
    expect(await reasonOf({ from: "0000-01-01" })).toBe("date_invalid");
    expect(await reasonOf({ from: "9999-12-31" })).toBe("date_invalid");
    expect(await reasonOf({ from: "2026-02-02", to: "2026-02-01" })).toBe("range_invalid");
    expect(await reasonOf({ from: "2025-01-01", to: "2026-01-02" })).toBe("range_too_long");
    expect(await reasonOf({ from: "2024-01-01", to: "2024-12-31" })).toBeNull();
  });

  test("con filtros, solo lo de ese workspace o esa tarea; los ajenos no existen", async () => {
    const me = world.people.member;
    const actor = session(me);
    const { portada, texto } = world.work.tasks;
    await addSession(db, me, { at: "2026-01-05T10:00:00Z", minutes: 25, taskId: portada.id });
    await addSession(db, me, { at: "2026-01-05T11:00:00Z", minutes: 10, taskId: texto.id });
    await addSession(db, me, { at: "2026-01-05T12:00:00Z", minutes: 5 });
    const inWorkspace = await focusStats(db, {
      actor,
      ...january,
      workspaceId: world.workspaces.foc,
    });
    expect(inWorkspace.ms).toBe(35 * MIN);
    const ofTask = await focusStats(db, { actor, ...january, taskId: portada.id });
    expect(ofTask.ms).toBe(25 * MIN);
    const outsider = session(world.people.outsider);
    for (const filter of [{ workspaceId: world.workspaces.foc }, { taskId: portada.id }]) {
      await expect(focusStats(db, { actor: outsider, ...filter })).rejects.toMatchObject({
        name: "NotFound",
      });
    }
  });
});

test("adv.token.stats-other-user: otra cuenta en la entrada no cambia de quién son los datos", async () => {
  const { member: me, owner } = world.people;
  await addSession(db, owner, { at: "2026-01-05T10:00:00Z", minutes: 25 });
  await addSession(db, me, { at: "2026-01-05T10:00:00Z", minutes: 5 });
  for (const actor of [session(me), token(me)]) {
    const input = { actor, ...january, userId: owner };
    expect((await focusStats(db, input)).ms).toBe(5 * MIN);
    expect((await exportFocus(db, input)).csv.trim().split("\r\n")).toHaveLength(2);
  }
});

describe("adv.pomodoro.stats-hide-lost-access", () => {
  const secret = async (actor: Actor) => {
    const stats = await focusStats(db, { actor, ...january });
    const { csv } = await exportFocus(db, { actor, ...january });
    return { stats, csv, all: JSON.stringify(stats) + csv };
  };

  test("al perder el acceso siguen los minutos, sin clave, título ni id", async () => {
    const me = world.people.guestView;
    const { portada, texto } = world.work.tasks;
    await addSession(db, me, { at: "2026-01-05T10:00:00Z", minutes: 25, taskId: portada.id });
    await addSession(db, me, { at: "2026-01-05T11:00:00Z", minutes: 10, taskId: texto.id });
    await addSession(db, me, { at: "2026-01-05T12:00:00Z", minutes: 5 });
    const { title, key } = await getTask(db, { actor: session(me), taskId: portada.id });
    const before = await secret(session(me));
    expect(before.all).toContain(title);
    expect(before.csv).toContain(key);

    await db
      .delete(member)
      .where(and(eq(member.userId, me), eq(member.organizationId, world.workspaces.foc)));
    const { stats, csv, all } = await secret(session(me));
    expect(stats.ms).toBe(40 * MIN);
    // Las dos juntas: ni siquiera se sabe cuántas tareas eran.
    expect(stats.tasks).toEqual([
      { task: { visible: false }, ms: 35 * MIN, sessions: 2 },
      { task: null, ms: 5 * MIN, sessions: 1 },
    ]);
    for (const hidden of [title, key, portada.id, texto.id]) expect(all).not.toContain(hidden);
    expect(csv.match(/Tarea no disponible/g)).toHaveLength(2);
  });

  test("trash.hidden-everywhere: en la papelera, igual; al restaurarla vuelve", async () => {
    const me = world.people.member;
    const { portada } = world.work.tasks;
    await addSession(db, me, { at: "2026-01-05T10:00:00Z", minutes: 25, taskId: portada.id });
    const { title, key } = await getTask(db, { actor: session(me), taskId: portada.id });
    const deleted = (at: string | null) =>
      db.update(tasks).set({ deletedAt: at }).where(eq(tasks.id, portada.id));
    await deleted("2026-01-06T00:00:00Z");
    const { stats, csv, all } = await secret(session(me));
    expect(stats.tasks).toEqual([{ task: { visible: false }, ms: 25 * MIN, sessions: 1 }]);
    expect(csv).toContain("Tarea no disponible");
    for (const hidden of [title, key, portada.id]) expect(all).not.toContain(hidden);
    await deleted(null);
    expect((await secret(session(me))).csv).toContain(key);
  });

  test("un token sin `read` ve minutos y ninguna tarea, ni puede filtrar por una", async () => {
    const me = world.people.member;
    const { portada } = world.work.tasks;
    await addSession(db, me, { at: "2026-01-05T10:00:00Z", minutes: 25, taskId: portada.id });
    const only = { ...token(me), scopes: ["pomodoro"] } as Actor;
    const { stats, all } = await secret(only);
    expect(stats.tasks).toEqual([{ task: { visible: false }, ms: 25 * MIN, sessions: 1 }]);
    expect(all).not.toContain(portada.id);
    await expect(
      focusStats(db, { actor: only, ...january, taskId: portada.id }),
    ).rejects.toBeInstanceOf(Error);
  });
});

test("tiempo dedicado de una tarea: los focos completados de todas las cuentas", async () => {
  const { member: me, owner } = world.people;
  const { portada, texto } = world.work.tasks;
  const at = "2026-01-05T10:00:00Z";
  const dedicated = async (taskId: string) =>
    (await getTask(db, { actor: session(owner), taskId })).dedicatedMs;
  expect(await dedicated(portada.id)).toBe(0);
  await addSession(db, me, {
    at,
    minutes: 25,
    taskId: portada.id,
    pauses: [["2026-01-05T10:20:00Z", null]],
  });
  await addSession(db, owner, { at, minutes: 10, taskId: portada.id });
  await addSession(db, owner, {
    at: "2026-01-05T11:00:00Z",
    minutes: 40,
    taskId: portada.id,
    status: "abandoned",
  });
  await addSession(db, owner, { at: "2026-01-05T12:00:00Z", minutes: 7, taskId: texto.id });
  expect(await dedicated(portada.id)).toBe(30 * MIN);
  expect(await dedicated(texto.id)).toBe(7 * MIN);
});
