import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { columns } from "../../db/schema/work";
import { Forbidden, Invalid } from "../../errors";
import type { ColumnCategory } from "../../work/values";
import { setColumnCategory } from "./set-category";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("cambiar la categoría de una columna", () => {
  test("el admin la cambia; un member no (403); una categoría desconocida es Invalid", async () => {
    const columnId = world.work.boards.tablero.columns.closed;
    await expect(
      setColumnCategory(db, { actor: session(world.people.member), columnId, category: "done" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      setColumnCategory(db, {
        actor: session(world.people.admin),
        columnId,
        category: "archived" as ColumnCategory,
      }),
    ).rejects.toBeInstanceOf(Invalid);
    await expectEmits(
      db,
      setColumnCategory,
      { actor: session(world.people.admin), columnId, category: "done" },
      ["column.category_changed"],
    );
    const [row] = await db
      .select({ category: columns.category })
      .from(columns)
      .where(eq(columns.id, columnId));
    expect(row?.category).toBe("done");
  });
});
