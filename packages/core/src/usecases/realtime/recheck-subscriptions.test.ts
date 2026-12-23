// realtime.recheckSubscriptions: qué suscripciones abiertas ya no se pueden leer (TRD §8).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { grants } from "../../db/schema/grants";
import { transferTask } from "../tasks/transfer";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { member } from "../../db/schema/auth";
import { recheckSubscriptions } from "./recheck-subscriptions";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

test("conserva las que siguen valiendo y devuelve las perdidas, en una pasada", async () => {
  const p = world.people;
  const foc = `ws:${world.workspaces.foc}`;
  const subscriptions = [
    { userId: p.owner, channel: foc },
    { userId: p.member, channel: foc },
    { userId: p.guestEdit, channel: foc },
    { userId: p.outsider, channel: foc },
    { userId: p.outsider, channel: `ws:${world.workspaces.otr}` },
    { userId: p.member, channel: `user:${p.member}` },
    { userId: p.member, channel: `user:${p.owner}` },
    { userId: p.member, channel: "ws:mal" },
    { userId: p.guestView, channel: `board:${world.work.boards.tablero.boardId}` },
    { userId: p.guestView, channel: `task:${world.work.tasks.boceto.id}` },
    { userId: p.guestView, channel: `task:${world.work.tasks.nomina.id}` },
    { userId: p.guestComment, channel: `task:${world.work.tasks.boceto.id}` },
    { userId: p.guestComment, channel: `board:${world.work.boards.tablero.boardId}` },
    { userId: p.owner, channel: "board:0190a000-0000-7000-8000-00000000dead" },
  ];
  expect(await recheckSubscriptions(db, { subscriptions })).toEqual([
    { userId: p.guestEdit, channel: foc },
    { userId: p.outsider, channel: foc },
    { userId: p.member, channel: `user:${p.owner}` },
    { userId: p.member, channel: "ws:mal" },
    { userId: p.guestView, channel: `task:${world.work.tasks.nomina.id}` },
    { userId: p.guestComment, channel: `board:${world.work.boards.tablero.boardId}` },
    { userId: p.owner, channel: "board:0190a000-0000-7000-8000-00000000dead" },
  ]);
});

test("al perder la membresía, pierde el canal del workspace", async () => {
  const channel = `ws:${world.workspaces.foc}`;
  const subscriptions = [{ userId: world.people.admin, channel }];
  expect(await recheckSubscriptions(db, { subscriptions })).toEqual([]);
  await db
    .delete(member)
    .where(
      and(eq(member.organizationId, world.workspaces.foc), eq(member.userId, world.people.admin)),
    );
  expect(await recheckSubscriptions(db, { subscriptions })).toEqual(subscriptions);
});

test("al transferir una tarea a otro proyecto, un guest del de origen la pierde con sus subtareas", async () => {
  const { portada, boceto, texto } = world.work.tasks;
  const { guestView, guestComment, owner } = world.people;
  const subscriptions = [portada, boceto, texto].flatMap((task) => [
    { userId: guestView, channel: `task:${task.id}` },
    { userId: owner, channel: `task:${task.id}` },
  ]);
  // El grant de tarea va con la tarea: ese guest la conserva, también en su nuevo proyecto.
  subscriptions.push({ userId: guestComment, channel: `task:${boceto.id}` });
  expect(await recheckSubscriptions(db, { subscriptions })).toEqual([]);
  await transferTask(db, {
    actor: { via: "session", userId: owner, activeWorkspaceId: null },
    taskId: portada.id,
    boardId: world.work.boards.interno.boardId,
  });
  expect(await recheckSubscriptions(db, { subscriptions })).toEqual([
    { userId: guestView, channel: `task:${portada.id}` },
    { userId: guestView, channel: `task:${boceto.id}` },
  ]);
  await db.delete(grants).where(eq(grants.userId, guestComment));
  expect(await recheckSubscriptions(db, { subscriptions })).toHaveLength(3);
});

test("más suscripciones que parámetros admite Postgres (65.535): se recomprueban igual", async () => {
  const { owner } = world.people;
  const gone = Array.from({ length: 70_000 }, (_, i) => ({
    userId: owner,
    channel: `task:0190a000-0000-7000-9000-${i.toString(16).padStart(12, "0")}`,
  }));
  const kept = { userId: owner, channel: `task:${world.work.tasks.texto.id}` };
  const lost = await recheckSubscriptions(db, { subscriptions: [...gone, kept] });
  expect(lost).toHaveLength(gone.length);
  expect(lost).not.toContainEqual(kept);
});
