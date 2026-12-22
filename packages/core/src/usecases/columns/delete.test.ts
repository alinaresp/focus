import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { addBoard, addTask } from "../../../test/work";
import { events } from "../../db/schema/events";
import { columns, tasks } from "../../db/schema/work";
import { Conflict, Forbidden, Invalid, NotFound } from "../../errors";
import { deleteColumn } from "./delete";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const owner = () => session(world.people.owner);

describe("borrar columna", () => {
  test("una vacía la borra el admin, sin destino; un member no (403)", async () => {
    const columnId = world.work.boards.tablero.columns.closed;
    await expect(
      deleteColumn(db, { actor: session(world.people.member), columnId }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expectEmits(db, deleteColumn, { actor: session(world.people.admin), columnId }, [
      "column.deleted",
    ]);
    expect(await db.select().from(columns).where(eq(columns.id, columnId))).toEqual([]);
  });

  test("con tareas exige un destino del mismo tablero", async () => {
    const { columns: c } = world.work.boards.tablero;
    const before = await eventState(db);
    await expect(
      deleteColumn(db, { actor: owner(), columnId: c.not_started }),
    ).rejects.toBeInstanceOf(Conflict);
    for (const targetColumnId of [c.not_started, c.not_started.toUpperCase()]) {
      await expect(
        deleteColumn(db, { actor: owner(), columnId: c.not_started, targetColumnId }),
      ).rejects.toBeInstanceOf(Invalid);
    }
    for (const targetColumnId of [
      world.work.boards.campana.columns.done,
      world.work.boards.ajeno.columns.done,
      crypto.randomUUID(),
      "x",
    ]) {
      await expect(
        deleteColumn(db, { actor: owner(), columnId: c.not_started, targetColumnId }),
      ).rejects.toBeInstanceOf(NotFound);
    }
    expect(await eventState(db)).toEqual(before);
  });

  test("can.system-bypasses: las tareas pasan al final del destino en su orden, movidas por el sistema", async () => {
    const { boardId, columns: c } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    const base = { workspaceId: world.workspaces.foc, boardId };
    const kept = await addTask(db, {
      ...base,
      columnId: c.done,
      title: "Ya hecha",
      position: "a0",
    });
    const first = await addTask(db, { ...base, columnId: c.active, title: "Una", position: "a0" });
    const second = await addTask(db, { ...base, columnId: c.active, title: "Dos", position: "a1" });
    const trashed = await addTask(db, {
      ...base,
      columnId: c.active,
      title: "Tirada",
      position: "a2",
    });
    await db
      .update(tasks)
      .set({ deletedAt: sql`now()` as unknown as string })
      .where(eq(tasks.id, trashed.id));

    const result = await expectEmits(
      db,
      deleteColumn,
      { actor: owner(), columnId: c.active, targetColumnId: c.done },
      ["task.moved", "task.moved", "column.deleted"],
    );
    expect(result.movedTasks).toBe(2);
    const inDone = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.columnId, c.done))
      .orderBy(tasks.position);
    expect(inDone.map((row) => row.id)).toEqual([kept.id, first.id, second.id]);
    // La de la papelera se queda sin columna: al restaurarla irá a la primera.
    const [gone] = await db.select().from(tasks).where(eq(tasks.id, trashed.id));
    expect(gone).toMatchObject({ columnId: null });
    expect(gone?.deletedAt).not.toBeNull();

    const moves = await db
      .select({ taskId: events.taskId, userId: events.actorId, client: events.actorClient })
      .from(events)
      .where(and(eq(events.type, "task.moved"), eq(events.boardId, boardId)))
      .orderBy(events.seq);
    expect(moves).toEqual([
      { taskId: first.id, userId: null, client: "system" },
      { taskId: second.id, userId: null, client: "system" },
    ]);
    const [deleted] = await db
      .select({ userId: events.actorId, client: events.actorClient })
      .from(events)
      .where(
        and(
          eq(events.type, "column.deleted"),
          eq(events.boardId, boardId),
          isNotNull(events.actorId),
        ),
      );
    expect(deleted).toEqual({ userId: world.people.owner, client: "web" });
  });

  test("una subtarea trasladada conserva su posición entre sus hermanas; el evento lleva el título", async () => {
    const { boardId, columns: c } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    const base = { workspaceId: world.workspaces.foc, boardId };
    const parent = await addTask(db, { ...base, columnId: c.not_started, title: "Padre" });
    const older = await addTask(db, {
      ...base,
      columnId: c.not_started,
      parentId: parent.id,
      title: "Primera",
      position: "a0",
    });
    const younger = await addTask(db, {
      ...base,
      columnId: c.active,
      parentId: parent.id,
      title: "Segunda",
      position: "a1",
    });
    await deleteColumn(db, { actor: owner(), columnId: c.active, targetColumnId: c.done });
    const siblings = await db
      .select({ id: tasks.id, columnId: tasks.columnId })
      .from(tasks)
      .where(eq(tasks.parentId, parent.id))
      .orderBy(tasks.position);
    expect(siblings).toEqual([
      { id: older.id, columnId: c.not_started },
      { id: younger.id, columnId: c.done },
    ]);
    const [moved] = await db
      .select({ payload: events.payload })
      .from(events)
      .where(and(eq(events.type, "task.moved"), eq(events.taskId, younger.id)));
    expect(moved?.payload).toEqual({
      title: "Segunda",
      fromColumnId: c.active,
      toColumnId: c.done,
      position: "a1",
    });
  });

  test("la última columna del tablero no se borra", async () => {
    const { boardId, columns: c } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    for (const columnId of [c.not_started, c.active, c.done]) {
      await deleteColumn(db, { actor: owner(), columnId });
    }
    await expect(deleteColumn(db, { actor: owner(), columnId: c.closed })).rejects.toBeInstanceOf(
      Conflict,
    );
    expect(await db.select().from(columns).where(eq(columns.boardId, boardId))).toHaveLength(1);
  });
});
