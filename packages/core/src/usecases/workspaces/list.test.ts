import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session, token } from "../../../test/invitations";
import { Forbidden } from "../../errors";
import { listWorkspaces } from "./list";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

describe("mis workspaces", () => {
  test("solo los de mis membresías, con mi rol", async () => {
    expect(await listWorkspaces(db, { actor: session(world.people.guestView) })).toEqual([
      { workspaceId: world.workspaces.foc, name: "Foco", key: "FOC", slug: "foco", role: "guest" },
    ]);
    expect(await listWorkspaces(db, { actor: session(world.people.outsider) })).toEqual([
      { workspaceId: world.workspaces.otr, name: "Otro", key: "OTR", slug: "otro", role: "owner" },
    ]);
    expect(await listWorkspaces(db, { actor: token(world.people.member) })).toHaveLength(1);
  });

  test("un token sin `read` o un actor sin cuenta no listan", async () => {
    await expect(
      listWorkspaces(db, {
        actor: { ...token(world.people.member), scopes: ["pomodoro"] } as never,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(listWorkspaces(db, { actor: { via: "system" } })).rejects.toBeInstanceOf(
      Forbidden,
    );
  });
});
