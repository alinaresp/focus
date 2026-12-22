import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { asc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { folders } from "../../db/schema/work";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { createFolder } from "./create";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const create = (userId: string, name: string, projectId: string = world.resources.project) =>
  createFolder(db, { actor: session(userId), projectId, name });

describe("crear carpeta", () => {
  test("un member crea carpetas, cada una al final de las del proyecto", async () => {
    await expectEmits(
      db,
      createFolder,
      { actor: session(world.people.member), projectId: world.resources.project, name: "Diseño" },
      ["folder.created"],
    );
    await create(world.people.admin, "Prensa");
    const rows = await db
      .select({ name: folders.name })
      .from(folders)
      .where(eq(folders.projectId, world.resources.project))
      .orderBy(asc(folders.position));
    expect(rows.map((row) => row.name)).toEqual(["Lanzamiento", "Diseño", "Prensa"]);
  });

  test("un guest con edit de proyecto no crea carpetas (403); el de tarea no ve el proyecto (404)", async () => {
    await expect(create(world.people.guestEdit, "X")).rejects.toBeInstanceOf(Forbidden);
    await expect(create(world.people.guestComment, "X")).rejects.toBeInstanceOf(NotFound);
  });

  test("en un proyecto de otro workspace, 404; nombre no válido, Invalid", async () => {
    await expect(create(world.people.owner, "X", world.spare.otrProject)).rejects.toBeInstanceOf(
      NotFound,
    );
    await expect(create(world.people.owner, "")).rejects.toBeInstanceOf(Invalid);
  });
});
