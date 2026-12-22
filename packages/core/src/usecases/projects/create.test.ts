import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session, token } from "../../../test/invitations";
import { projects } from "../../db/schema/work";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { createProject } from "./create";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const create = (userId: string, name: string, workspaceId = world.workspaces.foc) =>
  createProject(db, { actor: session(userId), workspaceId, name });

describe("crear proyecto", () => {
  test("un member lo crea con un slug del nombre, único en el workspace", async () => {
    const first = await expectEmits(
      db,
      createProject,
      { actor: session(world.people.member), workspaceId: world.workspaces.foc, name: "Año Nuevo" },
      ["project.created"],
    );
    expect(first.slug).toBe("ano-nuevo");
    expect((await create(world.people.owner, "año  nuevo")).slug).toBe("ano-nuevo-2");
    // En otro workspace, el mismo slug está libre; y «Producto» ya existe en FOC.
    expect((await create(world.people.outsider, "Año nuevo", world.workspaces.otr)).slug).toBe(
      "ano-nuevo",
    );
    expect((await create(world.people.admin, "Producto")).slug).toBe("producto-2");
    const [row] = await db.select().from(projects).where(eq(projects.id, first.projectId));
    expect(row).toMatchObject({
      name: "Año Nuevo",
      workspaceId: world.workspaces.foc,
      archivedAt: null,
    });
  });

  test("un nombre sin letras usa «proyecto» como slug", async () => {
    expect((await create(world.people.member, "¡¿!?")).slug).toBe("proyecto");
  });

  test("con un token de escritura, sí", async () => {
    const created = await createProject(db, {
      actor: token(world.people.member),
      workspaceId: world.workspaces.foc,
      name: "Desde el CLI",
    });
    expect(created.slug).toBe("desde-el-cli");
  });

  test("can.guest-edit-cannot-create-structure: un guest ve el workspace pero no crea (403)", async () => {
    for (const guest of ["guestView", "guestComment", "guestEdit"] as const) {
      const before = await eventState(db);
      await expect(create(world.people[guest], "Del guest")).rejects.toBeInstanceOf(Forbidden);
      expect(await eventState(db)).toEqual(before);
    }
  });

  test("quien no es del workspace no lo ve (404), tampoco con un id mal formado", async () => {
    await expect(create(world.people.outsider, "Intruso")).rejects.toBeInstanceOf(NotFound);
    await expect(create(world.people.member, "X", "no-es-un-uuid")).rejects.toBeInstanceOf(
      NotFound,
    );
  });

  test.each(["", "   ", "x".repeat(81), "a\u202Eb", "nul\u0000o", "suelto\uD800"])(
    "nombre no válido: %p",
    async (name) => {
      await expect(create(world.people.member, name)).rejects.toBeInstanceOf(Invalid);
    },
  );
});
