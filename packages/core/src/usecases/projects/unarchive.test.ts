import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { projects } from "../../db/schema/work";
import { Conflict, Forbidden } from "../../errors";
import { archiveProject } from "./archive";
import { unarchiveProject } from "./unarchive";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("desarchivar proyecto", () => {
  test("uno sin archivar no se desarchiva", async () => {
    await expect(
      unarchiveProject(db, {
        actor: session(world.people.owner),
        projectId: world.resources.project,
      }),
    ).rejects.toBeInstanceOf(Conflict);
  });

  test("el owner lo desarchiva; un member no (403)", async () => {
    await archiveProject(db, {
      actor: session(world.people.owner),
      projectId: world.resources.project,
    });
    await expect(
      unarchiveProject(db, {
        actor: session(world.people.member),
        projectId: world.resources.project,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expectEmits(
      db,
      unarchiveProject,
      { actor: session(world.people.owner), projectId: world.resources.project },
      ["project.unarchived"],
    );
    const [row] = await db.select().from(projects).where(eq(projects.id, world.resources.project));
    expect(row?.archivedAt).toBeNull();
  });
});
