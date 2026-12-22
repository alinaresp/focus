// realtime.authorizeSubscription: quién puede suscribirse a `ws:` y `user:` (TRD §8).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World, type WorldPerson } from "../../../test/fixtures/world";
import type { Actor } from "../../auth/can";
import { NotFound } from "../../errors";
import { authorizeSubscription } from "./authorize-subscription";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

const as = (person: WorldPerson): Actor => ({
  via: "session",
  userId: world.people[person],
  activeWorkspaceId: null,
});
const sub = (actor: Actor, channel: string) => authorizeSubscription(db, { actor, channel });

describe("canal del workspace", () => {
  test("owner, admin y member se suscriben", async () => {
    for (const person of ["owner", "admin", "member"] as const) {
      await sub(as(person), `ws:${world.workspaces.foc}`);
    }
  });

  test("ws.guest-cannot-sub-workspace-channel: un guest con grant recibe NotFound", async () => {
    for (const person of ["guestView", "guestComment", "guestEdit"] as const) {
      await expect(sub(as(person), `ws:${world.workspaces.foc}`)).rejects.toBeInstanceOf(NotFound);
    }
  });

  test("ws.sub-unauthorized-channel-not-found: otro workspace, uno que no existe o mal formado", async () => {
    const channels = [
      `ws:${world.workspaces.otr}`,
      "ws:0190a000-0000-7000-8000-00000000dead",
      `ws:${world.workspaces.foc.toUpperCase()}`,
      `ws:${world.workspaces.foc} `,
      "ws:foco",
      `project:${world.resources.project}`,
    ];
    for (const channel of channels) {
      await expect(sub(as("member"), channel)).rejects.toBeInstanceOf(NotFound);
    }
  });
});

describe("canal de la cuenta", () => {
  test("cada cuenta se suscribe a su propio canal", async () => {
    await sub(as("guestView"), `user:${world.people.guestView}`);
  });

  test("ws.user-channel-not-spoofable: el de otra cuenta no existe", async () => {
    await expect(sub(as("member"), `user:${world.people.owner}`)).rejects.toBeInstanceOf(NotFound);
    await expect(sub({ via: "system" }, `user:${world.people.owner}`)).rejects.toBeInstanceOf(
      NotFound,
    );
  });
});
