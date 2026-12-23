// realtime.channelPeople: a quién se enseña la presencia de un canal y de quién (TRD §8).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { channelPeople } from "./channel-people";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

test("solo quien puede leer el canal, por handle y sin datos personales", async () => {
  const userIds = Object.values(world.people);
  const handles = async (channel: string) =>
    (await channelPeople(db, { channel, userIds })).map((person) => person.handle);
  const team = ["admin", "member", "owner"];
  expect(await handles(`board:${world.work.boards.tablero.boardId}`)).toEqual(
    [...team, "guest_edit", "guest_view"].toSorted(),
  );
  expect(await handles(`task:${world.work.tasks.portada.id}`)).toEqual(
    [...team, "guest_comment", "guest_edit", "guest_view"].toSorted(),
  );
  expect(await handles(`task:${world.work.tasks.nomina.id}`)).toEqual(team);
  expect(await handles("board:0190a000-0000-7000-8000-00000000dead")).toEqual([]);
  // Solo de las cuentas que se piden, y solo lo público.
  expect(
    await channelPeople(db, {
      channel: `task:${world.work.tasks.portada.id}`,
      userIds: [world.people.guestComment, world.people.outsider],
    }),
  ).toEqual([
    {
      userId: world.people.guestComment,
      name: "guestComment",
      handle: "guest_comment",
      image: null,
    },
  ]);
});
