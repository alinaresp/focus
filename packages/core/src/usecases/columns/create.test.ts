import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session, token } from "../../../test/invitations";
import { columns } from "../../db/schema/work";
import { Forbidden, Invalid, NotFound } from "../../errors";
import type { ColumnCategory } from "../../work/values";
import { createColumn } from "./create";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const create = (userId: string, boardId: string, category: ColumnCategory = "active") =>
  createColumn(db, { actor: session(userId), boardId, name: "Revisión", category });

describe("crear columna", () => {
  test("el admin la crea al final del tablero", async () => {
    const { boardId } = world.work.boards.tablero;
    const created = await expectEmits(
      db,
      createColumn,
      { actor: session(world.people.admin), boardId, name: "Revisión", category: "active" },
      ["column.created"],
    );
    const rows = await db
      .select({ id: columns.id })
      .from(columns)
      .where(eq(columns.boardId, boardId))
      .orderBy(columns.position);
    expect(rows.at(-1)?.id).toBe(created.columnId);
    expect(rows).toHaveLength(5);
  });

  test("un member (403), un guest con edit (403) y un token del owner (403) no la crean", async () => {
    const { boardId } = world.work.boards.tablero;
    for (const actor of [
      session(world.people.member),
      session(world.people.guestEdit),
      token(world.people.owner),
    ]) {
      const before = await eventState(db);
      await expect(
        createColumn(db, { actor, boardId, name: "X", category: "active" }),
      ).rejects.toBeInstanceOf(Forbidden);
      expect(await eventState(db)).toEqual(before);
    }
  });

  test("un tablero de otro workspace no existe (404); categoría desconocida, Invalid", async () => {
    await expect(
      create(world.people.owner, world.work.boards.ajeno.boardId),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      create(world.people.owner, world.work.boards.tablero.boardId, "pending" as ColumnCategory),
    ).rejects.toBeInstanceOf(Invalid);
  });
});
