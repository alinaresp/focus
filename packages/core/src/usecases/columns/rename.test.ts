import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { columns } from "../../db/schema/work";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { renameColumn } from "./rename";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

describe("renombrar columna", () => {
  test("el owner la renombra; un member no (403)", async () => {
    const columnId = world.work.boards.tablero.columns.done;
    await expect(
      renameColumn(db, { actor: session(world.people.member), columnId, name: "X" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expectEmits(
      db,
      renameColumn,
      { actor: session(world.people.owner), columnId, name: "Terminado" },
      ["column.renamed"],
    );
    const [row] = await db
      .select({ name: columns.name })
      .from(columns)
      .where(eq(columns.id, columnId));
    expect(row?.name).toBe("Terminado");
  });

  test("una columna de otro workspace, inventada o mal formada no existe; nombre vacío, Invalid", async () => {
    for (const columnId of [world.work.boards.ajeno.columns.done, crypto.randomUUID(), "x"]) {
      await expect(
        renameColumn(db, { actor: session(world.people.owner), columnId, name: "X" }),
      ).rejects.toBeInstanceOf(NotFound);
    }
    await expect(
      renameColumn(db, {
        actor: session(world.people.owner),
        columnId: world.work.boards.tablero.columns.done,
        name: " ",
      }),
    ).rejects.toBeInstanceOf(Invalid);
  });
});
