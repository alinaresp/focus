// realtime.recheckSubscriptions: qué suscripciones abiertas ya no se pueden leer (TRD §8).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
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
  ];
  expect(await recheckSubscriptions(db, { subscriptions })).toEqual([
    { userId: p.member, channel: `user:${p.owner}` },
    { userId: p.member, channel: "ws:mal" },
    { userId: p.guestEdit, channel: foc },
    { userId: p.outsider, channel: foc },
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
