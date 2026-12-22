import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { Conflict, Forbidden, Invalid, NotFound } from "../../errors";
import { createTag } from "./create";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const create = (userId: string, name: string, workspaceId = world.workspaces.foc) =>
  createTag(db, { actor: session(userId), workspaceId, name });

describe("crear tag", () => {
  test("un member lo crea; el mismo nombre con otras mayúsculas choca, en otro workspace no", async () => {
    await expectEmits(
      db,
      createTag,
      { actor: session(world.people.member), workspaceId: world.workspaces.foc, name: "Urgente" },
      ["tag.created"],
    );
    await expect(create(world.people.admin, "  urgente ")).rejects.toBeInstanceOf(Conflict);
    await create(world.people.outsider, "urgente", world.workspaces.otr);
  });

  test("un guest no crea tags (403); quien no es del workspace, 404", async () => {
    await expect(create(world.people.guestEdit, "X")).rejects.toBeInstanceOf(Forbidden);
    await expect(create(world.people.outsider, "X")).rejects.toBeInstanceOf(NotFound);
  });

  test("nombre no válido: vacío o de más de 40 caracteres", async () => {
    await expect(create(world.people.member, "")).rejects.toBeInstanceOf(Invalid);
    await expect(create(world.people.member, "t".repeat(41))).rejects.toBeInstanceOf(Invalid);
  });
});
