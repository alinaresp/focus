import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { addBoard, addFolder } from "../../../test/work";
import { boards, projects } from "../../db/schema/work";
import { Conflict, NotFound } from "../../errors";
import { moveBoard } from "./move";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const rowOf = async (boardId: string) =>
  (await db.select().from(boards).where(eq(boards.id, boardId)))[0]!;

describe("mover un tablero de carpeta", () => {
  test("un member lo lleva al final de una carpeta y lo saca de ella; su dirección no cambia", async () => {
    const actor = session(world.people.member);
    const projectId = world.resources.project;
    const { boardId } = world.work.boards.tablero;
    const before = await rowOf(boardId);
    const folderId = await addFolder(db, { projectId, position: "a8" });
    const { boardId: first } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId,
    });
    await moveBoard(db, { actor, boardId: first, folderId });

    await expectEmits(db, moveBoard, { actor, boardId, folderId }, ["board.moved"]);
    const inside = await rowOf(boardId);
    expect(inside).toMatchObject({ folderId, slug: before.slug, name: before.name });
    expect(inside.position > (await rowOf(first)).position).toBe(true);

    await expectEmits(db, moveBoard, { actor, boardId, folderId: null }, ["board.moved"]);
    const outside = await rowOf(boardId);
    expect(outside.folderId).toBeNull();
    const others = (await db.select().from(boards).where(eq(boards.projectId, projectId))).filter(
      (board) => board.folderId === null && board.id !== boardId,
    );
    for (const other of others) expect(outside.position > other.position).toBe(true);
  });

  test("a donde ya está: ni cambia de sitio ni emite", async () => {
    const { boardId } = world.work.boards.campana;
    const before = await rowOf(boardId);
    const events = await eventState(db);
    await expect(
      moveBoard(db, {
        actor: session(world.people.member),
        boardId,
        folderId: before.folderId,
      }),
    ).resolves.toEqual({ folderId: before.folderId });
    expect(await rowOf(boardId)).toEqual(before);
    expect(await eventState(db)).toEqual(events);
  });

  test("idor.board-in-folder-of-other-project: una carpeta de otro proyecto no existe, igual que una inventada", async () => {
    const { boardId } = world.work.boards.tablero;
    const before = await rowOf(boardId);
    const events = await eventState(db);
    const foreign = await addFolder(db, { projectId: world.spare.focProject, position: "a0" });
    for (const folderId of [foreign, crypto.randomUUID(), "no-es-un-id"]) {
      await expect(
        moveBoard(db, { actor: session(world.people.owner), boardId, folderId }),
      ).rejects.toEqual(new NotFound("folder"));
    }
    await expect(
      moveBoard(db, {
        actor: session(world.people.owner),
        boardId: world.work.boards.ajeno.boardId,
        folderId: null,
      }),
    ).rejects.toBeInstanceOf(NotFound);
    expect(await rowOf(boardId)).toEqual(before);
    expect(await eventState(db)).toEqual(events);
  });

  test("en un proyecto archivado no se mueve nada", async () => {
    const projectId = world.spare.focProject;
    const { boardId } = await addBoard(db, { workspaceId: world.workspaces.foc, projectId });
    const folderId = await addFolder(db, { projectId, position: "a1" });
    await db
      .update(projects)
      .set({ archivedAt: "2026-12-25T00:00:00Z" })
      .where(eq(projects.id, projectId));
    await expect(
      moveBoard(db, { actor: session(world.people.owner), boardId, folderId }),
    ).rejects.toEqual(new Conflict("project_archived"));
    expect((await rowOf(boardId)).folderId).toBeNull();
  });
});
