import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { addChecklist } from "../../../test/checklists";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { newAccount, session, token } from "../../../test/invitations";
import { addBoard, addTask } from "../../../test/work";
import type { Actor } from "../../auth/can";
import { member } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { checklists, columns, taskAssignees, tags, taskTags, tasks } from "../../db/schema/work";
import { Conflict, Forbidden, Invalid, NotFound } from "../../errors";
import { transferTask } from "./transfer";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const row = async (taskId: string) =>
  (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]!;

describe("transferir tarea", () => {
  test("con su clave, subtareas (también en la papelera), asignados, tags y checklists", async () => {
    const { portada, boceto } = world.work.tasks;
    const tablero = world.work.boards.tablero;
    const trashed = await addTask(db, {
      workspaceId: world.workspaces.foc,
      boardId: tablero.boardId,
      columnId: tablero.columns.done,
      parentId: portada.id,
      title: "Tirada",
    });
    await db
      .update(tasks)
      .set({ deletedAt: sql`now()` as unknown as string })
      .where(eq(tasks.id, trashed.id));
    await db.insert(taskAssignees).values({ taskId: portada.id, userId: world.people.member });
    const [tag] = await db
      .insert(tags)
      .values({ workspaceId: world.workspaces.foc, name: "Viaja" })
      .returning({ id: tags.id });
    await db
      .insert(taskTags)
      .values({ taskId: portada.id, tagId: tag!.id, workspaceId: world.workspaces.foc });
    await addChecklist(db, portada.id, ["Uno"]);
    const before = await row(portada.id);

    // A otro proyecto: «Interno».
    const interno = world.work.boards.interno;
    await expectEmits(
      db,
      transferTask,
      { actor: session(world.people.member), taskId: portada.id, boardId: interno.boardId },
      ["task.transferred"],
    );
    const after = await row(portada.id);
    expect(after).toMatchObject({
      number: before.number,
      boardId: interno.boardId,
      columnId: interno.columns.not_started,
    });
    expect(await row(boceto.id)).toMatchObject({
      boardId: interno.boardId,
      columnId: interno.columns.not_started,
      parentId: portada.id,
    });
    expect(await row(trashed.id)).toMatchObject({
      boardId: interno.boardId,
      columnId: interno.columns.done,
    });
    expect(
      await db.select().from(taskAssignees).where(eq(taskAssignees.taskId, portada.id)),
    ).toHaveLength(1);
    expect(await db.select().from(taskTags).where(eq(taskTags.taskId, portada.id))).toHaveLength(1);
    expect(
      await db.select().from(checklists).where(eq(checklists.taskId, portada.id)),
    ).toHaveLength(1);
  });

  test("sin columna de la misma categoría en el destino, hay que elegirla", async () => {
    const { boardId, columns: c } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    await db.delete(columns).where(eq(columns.id, c.active));
    const { texto } = world.work.tasks;
    await expect(
      transferTask(db, { actor: session(world.people.member), taskId: texto.id, boardId }),
    ).rejects.toBeInstanceOf(Conflict);
    await transferTask(db, {
      actor: session(world.people.member),
      taskId: texto.id,
      boardId,
      columnId: c.done,
    });
    expect(await row(texto.id)).toMatchObject({ boardId, columnId: c.done });
  });

  test("idor.transfer-to-board-of-other-workspace: un tablero de OTR no existe", async () => {
    const { anuncio } = world.work.tasks;
    const before = await row(anuncio.id);
    for (const boardId of [world.work.boards.ajeno.boardId, crypto.randomUUID(), "x"]) {
      const state = await eventState(db);
      await expect(
        transferTask(db, { actor: session(world.people.owner), taskId: anuncio.id, boardId }),
      ).rejects.toBeInstanceOf(NotFound);
      expect(await eventState(db)).toEqual(state);
    }
    // Ni con una columna de otro tablero.
    await expect(
      transferTask(db, {
        actor: session(world.people.owner),
        taskId: anuncio.id,
        boardId: world.work.boards.tablero.boardId,
        columnId: world.work.boards.ajeno.columns.done,
      }),
    ).rejects.toBeInstanceOf(NotFound);
    expect(await row(anuncio.id)).toEqual(before);
  });

  test("guests: con edit de proyecto, solo dentro de él; una subtarea no viaja sola", async () => {
    const guest = session(world.people.guestEdit);
    const { anuncio, nomina } = world.work.tasks;
    await transferTask(db, {
      actor: guest,
      taskId: anuncio.id,
      boardId: world.work.boards.tablero.boardId,
    });
    // «Interno» no lo ve: el destino no existe para él.
    await expect(
      transferTask(db, {
        actor: guest,
        taskId: anuncio.id,
        boardId: world.work.boards.interno.boardId,
      }),
    ).rejects.toBeInstanceOf(NotFound);
    // Una tarea de «Interno» tampoco.
    await expect(
      transferTask(db, {
        actor: guest,
        taskId: nomina.id,
        boardId: world.work.boards.tablero.boardId,
      }),
    ).rejects.toBeInstanceOf(NotFound);
    // Con edit también en «Interno», sigue sin poder sacar tareas de un proyecto a otro: 403.
    await db.insert(grants).values({
      userId: world.people.guestEdit,
      workspaceId: world.workspaces.foc,
      resourceType: "project",
      resourceId: world.spare.focProject,
      level: "edit",
      grantedBy: world.people.owner,
    });
    const before = await row(anuncio.id);
    for (const [taskId, boardId] of [
      [anuncio.id, world.work.boards.interno.boardId],
      [nomina.id, world.work.boards.tablero.boardId],
    ] as const) {
      await expect(transferTask(db, { actor: guest, taskId, boardId })).rejects.toBeInstanceOf(
        Forbidden,
      );
    }
    expect(await row(anuncio.id)).toEqual(before);
    await expect(
      transferTask(db, {
        actor: session(world.people.guestView),
        taskId: anuncio.id,
        boardId: world.work.boards.campana.boardId,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    const sub = await addTask(db, {
      workspaceId: world.workspaces.foc,
      boardId: world.work.boards.tablero.boardId,
      columnId: world.work.boards.tablero.columns.active,
      parentId: anuncio.id,
      title: "Hija",
    });
    await expect(
      transferTask(db, {
        actor: session(world.people.owner),
        taskId: sub.id,
        boardId: world.work.boards.campana.boardId,
      }),
    ).rejects.toBeInstanceOf(Invalid);
  });

  test("un token con write (sin read) de una miembro transfiere entre proyectos", async () => {
    const tablero = world.work.boards.tablero;
    const t = await addTask(db, {
      workspaceId: world.workspaces.foc,
      boardId: tablero.boardId,
      columnId: tablero.columns.not_started,
      title: "Por token",
    });
    const actor = { ...token(world.people.member), scopes: ["write"] } as Actor;
    await transferTask(db, { actor, taskId: t.id, boardId: world.work.boards.interno.boardId });
    expect((await row(t.id)).boardId).toBe(world.work.boards.interno.boardId);
  });

  test("al mismo tablero: Invalid para quien lo ve, NotFound para un guest con solo la tarea", async () => {
    const tablero = world.work.boards.tablero;
    const t = await addTask(db, {
      workspaceId: world.workspaces.foc,
      boardId: tablero.boardId,
      columnId: tablero.columns.not_started,
      title: "Quieta",
    });
    await expect(
      transferTask(db, {
        actor: session(world.people.member),
        taskId: t.id,
        boardId: tablero.boardId,
      }),
    ).rejects.toBeInstanceOf(Invalid);
    const guest = await newAccount(db, "solo_quieta");
    await db
      .insert(member)
      .values({ organizationId: world.workspaces.foc, userId: guest.id, role: "guest" });
    await db.insert(grants).values({
      userId: guest.id,
      workspaceId: world.workspaces.foc,
      resourceType: "task",
      resourceId: t.id,
      level: "edit",
      grantedBy: world.people.owner,
    });
    for (const boardId of [tablero.boardId, crypto.randomUUID()]) {
      await expect(
        transferTask(db, { actor: session(guest.id), taskId: t.id, boardId }),
      ).rejects.toBeInstanceOf(NotFound);
    }
  });
});
