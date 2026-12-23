// Los destinos que se ofrecen al transferir son los que `transferTask` acepta: ni uno de más (que
// delataría un tablero o fallaría) ni uno de menos.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session, token } from "../../../test/invitations";
import { addBoard, addProject } from "../../../test/work";
import type { Actor } from "../../auth/can";
import { columns, projects } from "../../db/schema/work";
import { Conflict, Forbidden, NotFound } from "../../errors";
import { taskDestinations } from "./destinations";
import { transferTask } from "./transfer";
import { trashTask } from "./trash";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const boardsFor = async (userId: string, taskId = world.work.tasks.portada.id) =>
  (await taskDestinations(db, { actor: session(userId), taskId })).projects.flatMap((project) =>
    project.boards.map((board) => board.boardId),
  );

describe("destinos de una transferencia", () => {
  test("al equipo, los tableros de los proyectos sin archivar del workspace, sin el suyo", async () => {
    const old = await addProject(db, { workspaceId: world.workspaces.foc, name: "Viejo" });
    await addBoard(db, { workspaceId: world.workspaces.foc, projectId: old });
    await db
      .update(projects)
      .set({ archivedAt: sql`now()` })
      .where(eq(projects.id, old));
    const { campana, interno } = world.work.boards;
    expect((await boardsFor(world.people.member)).sort()).toEqual(
      [campana.boardId, interno.boardId].sort(),
    );
  });

  test("escalation.guest-view-cannot-trash-or-transfer: a quien no puede transferir no se le ofrece nada", async () => {
    // Con edit de proyecto, solo dentro de él.
    expect(await boardsFor(world.people.guestEdit)).toEqual([world.work.boards.campana.boardId]);
    // Con view, ni preguntar; y con el grant de otra tarea o de fuera, no existe.
    await expect(boardsFor(world.people.guestView)).rejects.toBeInstanceOf(Forbidden);
    await expect(boardsFor(world.people.outsider)).rejects.toBeInstanceOf(NotFound);
    const reader = { ...token(world.people.member), scopes: ["read" as const] } as Actor;
    await expect(
      taskDestinations(db, { actor: reader, taskId: world.work.tasks.portada.id }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  test("propone la columna de la misma categoría y transferir a ella funciona; sin ella, ninguna", async () => {
    const { campana } = world.work.boards;
    const bare = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    await db
      .delete(columns)
      .where(sql`${columns.boardId} = ${bare.boardId} AND ${columns.category} <> 'closed'`);
    const { texto } = world.work.tasks;
    const { projects: offered } = await taskDestinations(db, {
      actor: session(world.people.member),
      taskId: texto.id,
    });
    const all = offered.flatMap((project) => project.boards);
    expect(all.find((board) => board.boardId === bare.boardId)?.columnId).toBeNull();
    const same = all.find((board) => board.boardId === campana.boardId)!;
    expect(same.columnId).toBe(campana.columns.active);
    expect(offered.find((project) => project.current)?.boards).toContainEqual(same);
    expect(
      await transferTask(db, {
        actor: session(world.people.member),
        taskId: texto.id,
        boardId: same.boardId,
      }),
    ).toEqual({ boardId: campana.boardId, columnId: same.columnId! });
  });

  test("una subtarea no tiene destinos; una tarea en la papelera, conflicto", async () => {
    expect(await boardsFor(world.people.member, world.work.tasks.boceto.id)).toEqual([]);
    const { anuncio } = world.work.tasks;
    await trashTask(db, { actor: session(world.people.member), taskId: anuncio.id });
    await expect(boardsFor(world.people.member, anuncio.id)).rejects.toBeInstanceOf(Conflict);
  });
});
