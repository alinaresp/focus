import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { passMinutes } from "../../../test/focus";
import { session, token } from "../../../test/invitations";
import type { Actor } from "../../auth/can";
import { member } from "../../db/schema/auth";
import { startFocus } from "./start";
import { focusStatus } from "./status";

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
