import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { projects } from "../../db/schema/work";
import { Conflict, Forbidden, Invalid, NotFound } from "../../errors";
import { renameProject } from "./rename";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const rename = (userId: string, projectId: string, name = "Nuevo nombre") =>
  renameProject(db, { actor: session(userId), projectId, name });

describe("renombrar proyecto", () => {
  test("un member lo renombra; el slug no cambia", async () => {
    await expectEmits(
      db,
      renameProject,
      {
        actor: session(world.people.member),
        projectId: world.resources.project,
        name: "Producto 2",
      },
      ["project.renamed"],
    );
    const [row] = await db.select().from(projects).where(eq(projects.id, world.resources.project));
    expect(row).toMatchObject({ name: "Producto 2", slug: "producto" });
  });

  test("un guest que ve el proyecto no lo renombra (403); uno que no lo ve, 404", async () => {
    await expect(rename(world.people.guestView, world.resources.project)).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(rename(world.people.guestEdit, world.resources.project)).rejects.toBeInstanceOf(
      Forbidden,
    );
    // El guest de tarea no ve el proyecto (PRD §5.3).
    await expect(rename(world.people.guestComment, world.resources.project)).rejects.toBeInstanceOf(
      NotFound,
    );
  });

  test("un proyecto de otro workspace, inexistente o mal formado no existe (404)", async () => {
    for (const projectId of [world.spare.otrProject, crypto.randomUUID(), "x"]) {
      await expect(rename(world.people.owner, projectId)).rejects.toBeInstanceOf(NotFound);
    }
  });

  test("un proyecto archivado no se renombra", async () => {
    await db
      .update(projects)
      .set({ archivedAt: sql`now()` as unknown as string })
      .where(eq(projects.id, world.spare.focProject));
    await expect(rename(world.people.owner, world.spare.focProject)).rejects.toBeInstanceOf(
      Conflict,
    );
  });

  test("nombre no válido", async () => {
    await expect(rename(world.people.member, world.resources.project, " ")).rejects.toBeInstanceOf(
      Invalid,
    );
  });
});
