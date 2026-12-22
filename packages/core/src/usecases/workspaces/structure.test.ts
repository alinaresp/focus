// Estructura para la barra lateral: qué ve y qué puede hacer cada rol, decidido por can().
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { NotFound } from "../../errors";
import { workspaceStructure } from "./structure";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

const session = (userId: string) => ({ via: "session" as const, userId, activeWorkspaceId: null });
const structureFor = (userId: string, slug = "foco") =>
  workspaceStructure(db, { actor: session(userId), slug });

describe("can.member-creates-structure-not-manages: estructura según el rol", () => {
  test("el owner ve el árbol completo y puede crear y gestionar", async () => {
    const tree = await structureFor(world.people.owner);
    expect(tree.allowed).toEqual({ create: true, manage: true });
    expect(tree.role).toBe("owner");
    expect(tree.projects.map((p) => p.name)).toEqual(["Interno", "Producto"]);
    const producto = tree.projects.find((p) => p.slug === "producto")!;
    expect(producto.archived).toBe(false);
    expect(producto.boards.map((b) => b.slug)).toEqual(["tablero"]);
    expect(producto.folders).toEqual([
      {
        folderId: world.work.folders.lanzamiento,
        name: "Lanzamiento",
        boards: [{ boardId: world.work.boards.campana.boardId, slug: "campana", name: "Campaña" }],
      },
    ]);
  });

  test("el admin gestiona; el member crea pero no gestiona", async () => {
    expect((await structureFor(world.people.admin)).allowed).toEqual({
      create: true,
      manage: true,
    });
    const member = await structureFor(world.people.member);
    expect(member.allowed).toEqual({ create: true, manage: false });
    expect(member.projects).toHaveLength(2);
  });

  test("un guest solo ve los proyectos que le comparten, sin crear ni gestionar", async () => {
    const viewer = await structureFor(world.people.guestView);
    expect(viewer.allowed).toEqual({ create: false, manage: false });
    expect(viewer.projects.map((p) => p.slug)).toEqual(["producto"]);
    // Un grant de tarea no enseña su tablero ni su proyecto.
    const commenter = await structureFor(world.people.guestComment);
    expect(commenter.projects).toEqual([]);
    expect(JSON.stringify(commenter)).not.toContain("Interno");
  });

  test("alguien de fuera, una dirección inexistente o mal formada: 404", async () => {
    for (const [userId, slug] of [
      [world.people.outsider, "foco"],
      [world.people.member, "no-existe"],
      [world.people.member, "Foco/../x"],
      [world.people.member, "otro"],
    ] as const) {
      await expect(structureFor(userId, slug)).rejects.toBeInstanceOf(NotFound);
    }
  });
});
