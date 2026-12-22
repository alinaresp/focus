import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session, token } from "../../../test/invitations";
import { projects } from "../../db/schema/work";
import { Conflict, Forbidden, NotFound } from "../../errors";
import { createBoard } from "../boards/create";
import { createFolder } from "../folders/create";
import { archiveProject } from "./archive";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("archivar proyecto", () => {
  test("member y guests no archivan (403); quien no es del workspace, 404", async () => {
    for (const who of ["member", "guestView", "guestEdit"] as const) {
      await expect(
        archiveProject(db, {
          actor: session(world.people[who]),
          projectId: world.resources.project,
        }),
      ).rejects.toBeInstanceOf(Forbidden);
    }
    await expect(
      archiveProject(db, {
        actor: session(world.people.outsider),
        projectId: world.resources.project,
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  test("ningún token archiva, aunque sea del owner", async () => {
    await expect(
      archiveProject(db, { actor: token(world.people.owner), projectId: world.resources.project }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  test("el admin archiva; queda de solo lectura y no se archiva dos veces", async () => {
    await expectEmits(
      db,
      archiveProject,
      { actor: session(world.people.admin), projectId: world.resources.project },
      ["project.archived"],
    );
    const [row] = await db.select().from(projects).where(eq(projects.id, world.resources.project));
    expect(row?.archivedAt).not.toBeNull();
    const owner = session(world.people.owner);
    await expect(
      archiveProject(db, { actor: owner, projectId: world.resources.project }),
    ).rejects.toBeInstanceOf(Conflict);
    await expect(
      createBoard(db, { actor: owner, projectId: world.resources.project, name: "Nuevo" }),
    ).rejects.toBeInstanceOf(Conflict);
    await expect(
      createFolder(db, { actor: owner, projectId: world.resources.project, name: "Nueva" }),
    ).rejects.toBeInstanceOf(Conflict);
  });
});
