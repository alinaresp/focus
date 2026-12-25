// Reparto de la estructura por rol (D27, PRD §5.1–5.2), operación por operación:
// - can.member-creates-structure-not-manages: owner, admin y member crean y renombran; archivar,
//   desarchivar y borrar son de owner y admin (un member recibe 403: ve el proyecto).
// - can.guest-edit-cannot-create-structure: ningún guest crea ni renombra estructura, ni con edit de
//   proyecto; quien ve el proyecto recibe 403 y quien no, 404.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { eventState } from "../../test/events";
import { createWorld, type World, type WorldPerson } from "../../test/fixtures/world";
import { session } from "../../test/invitations";
import { addBoard, addFolder } from "../../test/work";
import { projects, tags } from "../db/schema/work";
import { Forbidden, NotFound } from "../errors";
import { createBoard } from "../usecases/boards/create";
import { deleteBoard } from "../usecases/boards/delete";
import { moveBoard } from "../usecases/boards/move";
import { renameBoard } from "../usecases/boards/rename";
import { createFolder } from "../usecases/folders/create";
import { deleteFolder } from "../usecases/folders/delete";
import { renameFolder } from "../usecases/folders/rename";
import { archiveProject } from "../usecases/projects/archive";
import { createProject } from "../usecases/projects/create";
import { renameProject } from "../usecases/projects/rename";
import { unarchiveProject } from "../usecases/projects/unarchive";
import { createTag } from "../usecases/tags/create";
import { renameTag } from "../usecases/tags/rename";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

let counter = 0;
const unique = (prefix: string) => `${prefix} ${++counter}`;

/** Cada operación prepara lo suyo, para que el orden de las personas no importe. */
const OPERATIONS: Record<string, (who: string) => Promise<unknown>> = {
  "crear proyecto": (who) =>
    createProject(db, {
      actor: session(who),
      workspaceId: world.workspaces.foc,
      name: unique("P"),
    }),
  "renombrar proyecto": (who) =>
    renameProject(db, {
      actor: session(who),
      projectId: world.resources.project,
      name: unique("P"),
    }),
  "crear carpeta": (who) =>
    createFolder(db, {
      actor: session(who),
      projectId: world.resources.project,
      name: unique("C"),
    }),
  "renombrar carpeta": (who) =>
    renameFolder(db, {
      actor: session(who),
      folderId: world.work.folders.lanzamiento,
      name: unique("C"),
    }),
  "crear tablero": (who) =>
    createBoard(db, { actor: session(who), projectId: world.resources.project, name: unique("T") }),
  "renombrar tablero": (who) =>
    renameBoard(db, {
      actor: session(who),
      boardId: world.work.boards.tablero.boardId,
      name: unique("T"),
    }),
  "mover tablero": async (who) => {
    const { boardId } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    return moveBoard(db, {
      actor: session(who),
      boardId,
      folderId: world.work.folders.lanzamiento,
    });
  },
  "crear tag": (who) =>
    createTag(db, { actor: session(who), workspaceId: world.workspaces.foc, name: unique("tag") }),
  "renombrar tag": async (who) => {
    const [tag] = await db
      .insert(tags)
      .values({ workspaceId: world.workspaces.foc, name: unique("tag") })
      .returning({ id: tags.id });
    return renameTag(db, { actor: session(who), tagId: tag!.id, name: unique("tag") });
  },
};

const MANAGE: Record<string, (who: string) => Promise<unknown>> = {
  "archivar y desarchivar proyecto": async (who) => {
    await archiveProject(db, { actor: session(who), projectId: world.spare.focProject });
    await unarchiveProject(db, { actor: session(who), projectId: world.spare.focProject });
  },
  "borrar carpeta vacía": async (who) =>
    deleteFolder(db, {
      actor: session(who),
      folderId: await addFolder(db, { projectId: world.resources.project, position: "a9" }),
    }),
  "borrar tablero vacío": async (who) =>
    deleteBoard(db, {
      actor: session(who),
      boardId: (
        await addBoard(db, {
          workspaceId: world.workspaces.foc,
          projectId: world.resources.project,
        })
      ).boardId,
    }),
};

describe("can.member-creates-structure-not-manages", () => {
  for (const role of ["owner", "admin", "member"] as const) {
    for (const [name, run] of Object.entries(OPERATIONS)) {
      test(`${role}: ${name}`, async () => {
        await run(world.people[role]);
      });
    }
  }
  for (const role of ["owner", "admin"] as const) {
    for (const [name, run] of Object.entries(MANAGE)) {
      test(`${role}: ${name}`, async () => {
        await run(world.people[role]);
      });
    }
  }
  for (const [name, run] of Object.entries(MANAGE)) {
    test(`member: ${name} → 403, sin eventos`, async () => {
      const before = await eventState(db);
      await expect(run(world.people.member)).rejects.toBeInstanceOf(Forbidden);
      expect(await eventState(db)).toEqual(before);
    });
  }
  test("tras archivar y desarchivar, «Interno» queda activo", async () => {
    const [row] = await db
      .select({ archivedAt: projects.archivedAt })
      .from(projects)
      .where(eq(projects.id, world.spare.focProject));
    expect(row?.archivedAt).toBeNull();
  });
});

describe("can.guest-edit-cannot-create-structure", () => {
  // Ven el proyecto de sus grants («Producto»): 403. «Interno» no lo ven, y el guest de tarea no ve
  // ningún proyecto: 404.
  const EXPECTED: Record<
    Exclude<WorldPerson, "owner" | "admin" | "member" | "outsider">,
    Record<string, unknown>
  > = {
    guestView: { "archivar y desarchivar proyecto": NotFound, "renombrar tag": NotFound },
    guestEdit: { "archivar y desarchivar proyecto": NotFound, "renombrar tag": NotFound },
    guestComment: {
      "renombrar proyecto": NotFound,
      "crear carpeta": NotFound,
      "renombrar carpeta": NotFound,
      "crear tablero": NotFound,
      "renombrar tablero": NotFound,
      "mover tablero": NotFound,
      "archivar y desarchivar proyecto": NotFound,
      "borrar carpeta vacía": NotFound,
      "borrar tablero vacío": NotFound,
      "renombrar tag": NotFound,
    },
  };
  for (const [guest, overrides] of Object.entries(EXPECTED)) {
    for (const [name, run] of Object.entries({ ...OPERATIONS, ...MANAGE })) {
      const expected = (overrides[name] ?? Forbidden) as typeof Forbidden;
      test(`${guest}: ${name} → ${expected.name}`, async () => {
        const before = await eventState(db);
        await expect(run(world.people[guest as WorldPerson])).rejects.toBeInstanceOf(expected);
        expect(await eventState(db)).toEqual(before);
      });
    }
  }
});
