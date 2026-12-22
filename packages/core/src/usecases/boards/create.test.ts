import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { asc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { addFolder } from "../../../test/work";
import { boards, columns } from "../../db/schema/work";
import { Forbidden, NotFound } from "../../errors";
import { createBoard } from "./create";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const create = (input: { userId: string; name: string; projectId?: string; folderId?: string }) =>
  createBoard(db, {
    actor: session(input.userId),
    projectId: input.projectId ?? world.resources.project,
    name: input.name,
    ...(input.folderId === undefined ? {} : { folderId: input.folderId }),
  });

describe("crear tablero", () => {
  test("nace con una columna de cada categoría, en el orden del flujo", async () => {
    const created = await expectEmits(
      db,
      createBoard,
      { actor: session(world.people.member), projectId: world.resources.project, name: "Prensa" },
      ["board.created"],
    );
    const rows = await db
      .select({ name: columns.name, category: columns.category })
      .from(columns)
      .where(eq(columns.boardId, created.boardId))
      .orderBy(asc(columns.position));
    expect(rows).toEqual([
      { name: "Por hacer", category: "not_started" },
      { name: "En progreso", category: "active" },
      { name: "Hecho", category: "done" },
      { name: "Cerrada", category: "closed" },
    ]);
    expect(created.slug).toBe("prensa");
  });

  test("en una carpeta del proyecto va al final de ella; el slug es único en el proyecto", async () => {
    const { lanzamiento } = world.work.folders;
    const created = await create({
      userId: world.people.admin,
      name: "Campaña",
      folderId: lanzamiento,
    });
    expect(created.slug).toBe("campana-2");
    const rows = await db
      .select({ id: boards.id, position: boards.position })
      .from(boards)
      .where(eq(boards.folderId, lanzamiento))
      .orderBy(asc(boards.position));
    expect(rows.map((row) => row.id)).toEqual([world.work.boards.campana.boardId, created.boardId]);
    expect(rows[1]!.position > rows[0]!.position).toBe(true);
    // «General» existe en otro proyecto: aquí está libre.
    expect((await create({ userId: world.people.member, name: "General" })).slug).toBe("general");
  });

  test("idor.board-in-folder-of-other-project: una carpeta de otro proyecto no existe (404)", async () => {
    const otherFolder = await addFolder(db, { projectId: world.spare.focProject, name: "Ajena" });
    const foreignFolder = await addFolder(db, {
      projectId: world.spare.otrProject,
      name: "De OTR",
    });
    for (const folderId of [otherFolder, foreignFolder, crypto.randomUUID(), "x"]) {
      const before = await eventState(db);
      const count = (await db.select().from(boards)).length;
      await expect(
        create({ userId: world.people.owner, name: "Colado", folderId }),
      ).rejects.toBeInstanceOf(NotFound);
      expect((await db.select().from(boards)).length).toBe(count);
      expect(await eventState(db)).toEqual(before);
    }
  });

  test("un guest no crea tableros, ni con edit de proyecto (403)", async () => {
    await expect(create({ userId: world.people.guestEdit, name: "X" })).rejects.toBeInstanceOf(
      Forbidden,
    );
  });
});
