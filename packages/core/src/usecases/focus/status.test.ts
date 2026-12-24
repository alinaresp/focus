import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { clearFocus, passMinutes } from "../../../test/focus";
import { session, token } from "../../../test/invitations";
import type { Actor } from "../../auth/can";
import { member } from "../../db/schema/auth";
import { getTask } from "../tasks/get";
import { trashTask } from "../tasks/trash";
import { discardFocus } from "./discard";
import { startFocus } from "./start";
import { focusStatus } from "./status";
import { stopFocus } from "./stop";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

test("cada cuenta ve su sesión, con la hora del servidor", async () => {
  const actor = session(world.people.member);
  await startFocus(db, { actor, kind: "focus" });
  await passMinutes(db, world.people.member, 12);
  const mine = await focusStatus(db, { actor });
  expect(Math.round(mine.session!.elapsedMs / 60_000)).toBe(12);
  const started = Temporal.Instant.from(mine.session!.startedAt);
  expect(
    started.until(mine.serverNow).total("milliseconds") - mine.session!.elapsedMs,
  ).toBeLessThan(2);

  const theirs = await focusStatus(db, { actor: session(world.people.owner) });
  expect(theirs).toMatchObject({
    session: null,
    next: { kind: "focus", cycleIndex: 1, minutes: 25 },
    longBreakEvery: 4,
  });
});

test("quien pierde el acceso a la tarea conserva la sesión sin su clave ni su título", async () => {
  const userId = world.people.guestView;
  const actor = session(userId);
  const { texto } = world.work.tasks;
  await startFocus(db, { actor, kind: "focus", taskId: texto.id });
  // Un token sin `read` tampoco los ve, aunque la cuenta pueda.
  const timer = { ...token(userId), scopes: ["pomodoro"] } as Actor;
  expect((await focusStatus(db, { actor: timer })).session?.task).toEqual({ visible: false });
  expect((await focusStatus(db, { actor })).session?.task).toMatchObject({ taskId: texto.id });

  await db
    .delete(member)
    .where(and(eq(member.userId, userId), eq(member.organizationId, world.workspaces.foc)));
  const state = await focusStatus(db, { actor });
  expect(state.session).toMatchObject({ status: "running", task: { visible: false } });
  expect(JSON.stringify(state)).not.toContain(texto.id);
});

test("trash.hidden-everywhere: con la tarea en la papelera la sesión sigue, sin nombrarla", async () => {
  const actor = session(world.people.owner);
  const { portada } = world.work.tasks;
  const { title } = await getTask(db, { actor, taskId: portada.id });
  await startFocus(db, { actor, kind: "focus", taskId: portada.id });
  expect((await focusStatus(db, { actor })).session?.task).toMatchObject({ title });
  await trashTask(db, { actor, taskId: portada.id });
  const state = await focusStatus(db, { actor });
  expect(state.session).toMatchObject({ status: "running", task: { visible: false } });
  // Tampoco al acabar.
  const stopped = await stopFocus(db, { actor });
  expect(stopped.ended?.task).toEqual({ visible: false });
  expect(JSON.stringify([state, stopped])).not.toContain(title);
});

test("`ended` distingue llegar a cero de detenerla antes o descartarla, y cuánto hace", async () => {
  const me = world.people.admin;
  const actor = session(me);
  expect((await focusStatus(db, { actor })).ended).toBeNull();
  const run = async (minutes: number, close: typeof stopFocus | typeof discardFocus) => {
    // Las anteriores se movieron en el tiempo: solas, la última es la que se acaba de cerrar.
    await clearFocus(db, me);
    const { session: started } = await startFocus(db, { actor, kind: "focus", minutes: 25 });
    await passMinutes(db, me, minutes);
    const { ended } = await close(db, { actor });
    expect(ended?.id).toBe(started!.id);
    return ended;
  };
  expect(await run(24.9, stopFocus)).toMatchObject({ kind: "focus", finished: false });
  expect(await run(24.9, discardFocus)).toMatchObject({ finished: false });
  // La detiene tres minutos después de llegar a cero: acabó entonces.
  const late = await run(28, stopFocus);
  expect(late?.finished).toBe(true);
  expect(Math.round(late!.agoMs / 60_000)).toBe(3);
  expect(late).toMatchObject({ ms: 25 * 60_000, task: null });
});
