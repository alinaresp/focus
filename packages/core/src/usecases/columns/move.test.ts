import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { columns } from "../../db/schema/work";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { moveColumn } from "./move";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const order = async (boardId: string) =>
  (
    await db
      .select({ id: columns.id })
      .from(columns)
      .where(eq(columns.boardId, boardId))
      .orderBy(columns.position)
  ).map((row) => row.id);

describe("reordenar columnas", () => {
  test("a la primera posición, entre dos y al final", async () => {
    const { boardId, columns: c } = world.work.boards.tablero;
    const admin = session(world.people.admin);
    await expectEmits(db, moveColumn, { actor: admin, columnId: c.closed, afterColumnId: null }, [
      "column.moved",
    ]);
    expect(await order(boardId)).toEqual([c.closed, c.not_started, c.active, c.done]);
    await moveColumn(db, { actor: admin, columnId: c.done, afterColumnId: c.closed });
    expect(await order(boardId)).toEqual([c.closed, c.done, c.not_started, c.active]);
    await moveColumn(db, { actor: admin, columnId: c.closed, afterColumnId: c.active });
    expect(await order(boardId)).toEqual([c.done, c.not_started, c.active, c.closed]);
  });

  test("detrás de sí misma, Invalid; detrás de una de otro tablero, 404; un member, 403", async () => {
    const { columns: c } = world.work.boards.tablero;
    const owner = session(world.people.owner);
    for (const afterColumnId of [c.done, c.done.toUpperCase()]) {
      await expect(
        moveColumn(db, { actor: owner, columnId: c.done, afterColumnId }),
      ).rejects.toBeInstanceOf(Invalid);
    }
    // El mismo UUID en mayúsculas es la misma columna, no una ajena.
    await moveColumn(db, { actor: owner, columnId: c.done, afterColumnId: c.active.toUpperCase() });
    for (const afterColumnId of [
      world.work.boards.campana.columns.done,
      world.work.boards.ajeno.columns.done,
      crypto.randomUUID(),
    ]) {
      await expect(
        moveColumn(db, { actor: owner, columnId: c.done, afterColumnId }),
      ).rejects.toBeInstanceOf(NotFound);
    }
    await expect(
      moveColumn(db, {
        actor: session(world.people.member),
        columnId: c.done,
        afterColumnId: null,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
