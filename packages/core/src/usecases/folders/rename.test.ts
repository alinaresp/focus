import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { addFolder } from "../../../test/work";
import { folders } from "../../db/schema/work";
import { Forbidden, NotFound } from "../../errors";
import { renameFolder } from "./rename";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("renombrar carpeta", () => {
  test("un member la renombra", async () => {
    await expectEmits(
      db,
      renameFolder,
      {
        actor: session(world.people.member),
        folderId: world.work.folders.lanzamiento,
        name: "Salida",
      },
      ["folder.renamed"],
    );
    const [row] = await db
      .select({ name: folders.name })
      .from(folders)
      .where(eq(folders.id, world.work.folders.lanzamiento));
    expect(row?.name).toBe("Salida");
  });

  test("un guest no la renombra; una carpeta de otro workspace no existe para él", async () => {
    await expect(
      renameFolder(db, {
        actor: session(world.people.guestEdit),
        folderId: world.work.folders.lanzamiento,
        name: "X",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    const foreign = await addFolder(db, { projectId: world.spare.otrProject, name: "Ajena" });
    await expect(
      renameFolder(db, { actor: session(world.people.owner), folderId: foreign, name: "X" }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
