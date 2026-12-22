import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { addFolder } from "../../../test/work";
import { folders } from "../../db/schema/work";
import { Conflict, Forbidden } from "../../errors";
import { deleteFolder } from "./delete";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("borrar carpeta", () => {
  test("una carpeta con tableros no se borra", async () => {
    const before = await eventState(db);
    await expect(
      deleteFolder(db, {
        actor: session(world.people.owner),
        folderId: world.work.folders.lanzamiento,
      }),
    ).rejects.toBeInstanceOf(Conflict);
    expect(await eventState(db)).toEqual(before);
  });

  test("una vacía la borra el admin, no un member (403)", async () => {
    const folderId = await addFolder(db, {
      projectId: world.resources.project,
      name: "Vacía",
      position: "a5",
    });
    await expect(
      deleteFolder(db, { actor: session(world.people.member), folderId }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expectEmits(db, deleteFolder, { actor: session(world.people.admin), folderId }, [
      "folder.deleted",
    ]);
    expect(await db.select().from(folders).where(eq(folders.id, folderId))).toEqual([]);
  });
});
