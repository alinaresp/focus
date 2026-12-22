import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { addBoard } from "../../../test/work";
import { boards, columns, tasks } from "../../db/schema/work";
import { Conflict, Forbidden } from "../../errors";
import { deleteBoard } from "./delete";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const remove = (userId: string, boardId: string) =>
  deleteBoard(db, { actor: session(userId), boardId });

describe("borrar tablero", () => {
  test("con tareas no se borra, tampoco si solo quedan en la papelera", async () => {
    const { campana } = world.work.boards;
    await expect(remove(world.people.owner, campana.boardId)).rejects.toBeInstanceOf(Conflict);
    await db
      .update(tasks)
      .set({ deletedAt: sql`now()` as unknown as string })
      .where(eq(tasks.boardId, campana.boardId));
    await expect(remove(world.people.owner, campana.boardId)).rejects.toBeInstanceOf(Conflict);
  });

  test("uno vacío lo borra el admin, con sus columnas; un member no (403)", async () => {
    const { boardId } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    await expect(remove(world.people.member, boardId)).rejects.toBeInstanceOf(Forbidden);
    await expectEmits(db, deleteBoard, { actor: session(world.people.admin), boardId }, [
      "board.deleted",
    ]);
    expect(await db.select().from(boards).where(eq(boards.id, boardId))).toEqual([]);
    expect(await db.select().from(columns).where(eq(columns.boardId, boardId))).toEqual([]);
  });
});
