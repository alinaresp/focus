// Qué se puede elegir como filtro de un tablero, según quien mira.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { member } from "../../db/schema/auth";
import { tags, taskAssignees, taskTags } from "../../db/schema/work";
import { NotFound } from "../../errors";
import { taskFilters } from "./filters";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  const { foc, otr } = world.workspaces;
  const rows = await db
    .insert(tags)
    .values([
      { workspaceId: foc, name: "visible" },
      { workspaceId: foc, name: "Secreto" },
      { workspaceId: otr, name: "Ajeno" },
    ])
    .returning({ id: tags.id });
  await db.insert(taskTags).values([
    { taskId: world.work.tasks.texto.id, tagId: rows[0]!.id, workspaceId: foc },
    { taskId: world.work.tasks.nomina.id, tagId: rows[1]!.id, workspaceId: foc },
  ]);
});
afterAll(() => db.close());

const filters = (userId: string, boardId = world.work.boards.tablero.boardId) =>
  taskFilters(db, { actor: session(userId), boardId });

describe("adv.url-filters-tampering (núcleo): solo se ofrece lo que quien mira puede ver", () => {
  test("un member: el equipo, los guests del proyecto y todos los tags del workspace", async () => {
    const { people, tags: offered } = await filters(world.people.member);
    // guest_comment solo tiene un grant de tarea: no lee el proyecto.
    expect(people.map((p) => p.handle)).toEqual([
      "admin",
      "guest_edit",
      "guest_view",
      "member",
      "owner",
    ]);
    expect(offered.map((tag) => tag.name)).toEqual(["Secreto", "visible"]);
    expect(JSON.stringify(people)).not.toContain("@foco.test");
  });

  test("un guest del proyecto solo ve los tags de lo que puede leer", async () => {
    expect((await filters(world.people.guestView)).tags.map((tag) => tag.name)).toEqual([
      "visible",
    ]);
  });

  test("quien sigue asignado sin poder leer el proyecto también se puede elegir", async () => {
    await db
      .insert(taskAssignees)
      .values({ taskId: world.work.tasks.texto.id, userId: world.people.admin });
    await db.delete(member).where(eq(member.userId, world.people.admin));
    const { people } = await filters(world.people.member);
    expect(people.map((p) => p.handle)).toContain("admin");
    const other = await filters(world.people.member, world.work.boards.campana.boardId);
    expect(other.people.map((p) => p.handle)).not.toContain("admin");
  });

  test("sin leer el proyecto, el tablero no existe", async () => {
    for (const who of [world.people.guestComment, world.people.outsider]) {
      await expect(filters(who)).rejects.toBeInstanceOf(NotFound);
    }
    await expect(
      filters(world.people.member, world.work.boards.ajeno.boardId),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
