import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { boards } from "../../db/schema/work";
import { Forbidden, NotFound } from "../../errors";
import { renameBoard } from "./rename";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("renombrar tablero", () => {
  test("un member lo renombra; el slug no cambia", async () => {
    const { boardId } = world.work.boards.tablero;
    await expectEmits(
      db,
      renameBoard,
      { actor: session(world.people.member), boardId, name: "Principal" },
      ["board.renamed"],
    );
    const [row] = await db.select().from(boards).where(eq(boards.id, boardId));
    expect(row).toMatchObject({ name: "Principal", slug: "tablero" });
  });

  test("un guest no lo renombra (403); el tablero de otro workspace no existe (404)", async () => {
    await expect(
      renameBoard(db, {
        actor: session(world.people.guestView),
        boardId: world.work.boards.tablero.boardId,
        name: "X",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      renameBoard(db, {
        actor: session(world.people.owner),
        boardId: world.work.boards.ajeno.boardId,
        name: "X",
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
