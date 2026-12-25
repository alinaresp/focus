import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { newAccount, session } from "../../../test/invitations";
import { addBoard, addTask } from "../../../test/work";
import { member } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { tasks } from "../../db/schema/work";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { moveTask } from "./move";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const board = () => world.work.boards.tablero;
const cards = async (columnId: string) =>
  (
    await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.columnId, columnId), isNull(tasks.parentId), isNull(tasks.deletedAt)))
      .orderBy(asc(tasks.position))
  ).map((row) => row.id);
const move = (
  taskId: string,
  columnId: string,
  afterTaskId?: string | null,
  by = world.people.member,
) =>
  moveTask(db, {
    actor: session(by),
    taskId,
    columnId,
    ...(afterTaskId === undefined ? {} : { afterTaskId }),
  });

describe("bajar un sitio, sin saber cuál es la siguiente", () => {
  test("queda tras ella, sin contar la papelera; la última y una subtarea no bajan", async () => {
    const { boardId, columns } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    const columnId = columns.not_started;
    const base = { workspaceId: world.workspaces.foc, boardId, columnId };
    const [a, b, c] = [
      await addTask(db, { ...base, title: "A" }),
      await addTask(db, { ...base, title: "B" }),
      await addTask(db, { ...base, title: "C" }),
    ];
    const gone = await addTask(db, { ...base, title: "En la papelera", position: "a00V" });
    await db
      .update(tasks)
      .set({ deletedAt: sql`now()` })
      .where(eq(tasks.id, gone.id));
    const actor = session(world.people.member);
    const down = (taskId: string, to = columnId) =>
      moveTask(db, { actor, taskId, columnId: to, afterTaskId: "next" });
    const input = { actor, taskId: a.id, columnId, afterTaskId: "next" };
    await expectEmits(db, moveTask, input, ["task.moved"]);
    expect(await cards(columnId)).toEqual([b.id, a.id, c.id]);
    await down(a.id);
    expect(await cards(columnId)).toEqual([b.id, c.id, a.id]);
    const before = await eventState(db);
    await down(a.id);
    expect(await cards(columnId)).toEqual([b.id, c.id, a.id]);
    expect(await eventState(db)).toEqual(before);

    // Solo tiene sentido en su columna, y una subtarea se ordena entre sus hermanas.
    await expect(down(b.id, columns.active)).rejects.toBeInstanceOf(Invalid);
    const child = await addTask(db, { ...base, title: "Hija", parentId: b.id });
    await expect(down(child.id)).rejects.toBeInstanceOf(Invalid);
  });

  test("quien solo tiene la tarea no puede saber así si hay otra debajo", async () => {
    const { boardId, columns } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    const columnId = columns.not_started;
    const base = { workspaceId: world.workspaces.foc, boardId, columnId };
    const own = await addTask(db, { ...base, title: "Suya" });
    const guest = await newAccount(db, "solo_una");
    await db
      .insert(member)
      .values({ organizationId: world.workspaces.foc, userId: guest.id, role: "guest" });
    await db.insert(grants).values({
      userId: guest.id,
      workspaceId: world.workspaces.foc,
      resourceType: "task",
      resourceId: own.id,
      level: "edit",
      grantedBy: world.people.owner,
    });
    const input = { actor: session(guest.id), taskId: own.id, columnId, afterTaskId: "next" };
    const alone = await moveTask(db, input).catch((error: unknown) => error);
    await addTask(db, { ...base, title: "La de otra persona" });
    const followed = await moveTask(db, input).catch((error: unknown) => error);
    expect(alone).toBeInstanceOf(NotFound);
    expect(followed).toEqual(alone);
  });
});

describe("mover tarea", () => {
  test("a otra columna, al final, al principio y tras una tarjeta; solo cambia su fila", async () => {
    const { done } = board().columns;
    const base = { workspaceId: world.workspaces.foc, boardId: board().boardId, columnId: done };
    const a = await addTask(db, { ...base, title: "A" });
    const b = await addTask(db, { ...base, title: "B" });
    const { portada } = world.work.tasks;
    const before = await db.select().from(tasks).where(eq(tasks.id, a.id));
    await expectEmits(
      db,
      moveTask,
      { actor: session(world.people.member), taskId: portada.id, columnId: done },
      ["task.moved"],
    );
    expect(await cards(done)).toEqual([a.id, b.id, portada.id]);
    expect(await db.select().from(tasks).where(eq(tasks.id, a.id))).toEqual(before);
    await move(portada.id, done, null);
    expect(await cards(done)).toEqual([portada.id, a.id, b.id]);
    await move(portada.id, done, a.id);
    expect(await cards(done)).toEqual([a.id, portada.id, b.id]);
  });

  test("por clave, igual que por UUID; soltar en el mismo sitio no emite", async () => {
    const { active } = board().columns;
    await move(`FOC-${world.work.tasks.texto.number}`, active);
    const before = await eventState(db);
    await move(`foc-${world.work.tasks.texto.number}`, active);
    expect(await eventState(db)).toEqual(before);
  });

  test("idor.move-task-of-other-workspace-by-key-and-uuid: una tarea de OTR no existe", async () => {
    const { factura } = world.work.tasks;
    for (const ref of [
      factura.id,
      `OTR-${factura.number}`,
      "FOC-99999",
      "nada-1",
      crypto.randomUUID(),
    ]) {
      const before = await eventState(db);
      await expect(
        move(ref, world.work.boards.ajeno.columns.done, undefined, world.people.owner),
      ).rejects.toBeInstanceOf(NotFound);
      expect(await eventState(db)).toEqual(before);
    }
  });

  test("idor.move-to-column-of-other-board: una columna de otro tablero o workspace no existe", async () => {
    const { portada } = world.work.tasks;
    const [row] = await db.select().from(tasks).where(eq(tasks.id, portada.id));
    for (const columnId of [
      world.work.boards.campana.columns.done,
      world.work.boards.interno.columns.done,
      world.work.boards.ajeno.columns.done,
      crypto.randomUUID(),
      "x",
    ]) {
      const before = await eventState(db);
      await expect(
        move(portada.id, columnId, undefined, world.people.owner),
      ).rejects.toBeInstanceOf(NotFound);
      expect(await eventState(db)).toEqual(before);
    }
    // Ni tras una tarjeta que no está en la columna destino.
    await expect(
      move(portada.id, board().columns.closed, world.work.tasks.texto.id),
    ).rejects.toBeInstanceOf(NotFound);
    expect(await db.select().from(tasks).where(eq(tasks.id, portada.id))).toEqual([row!]);
  });

  test("una subtarea cambia de columna pero no se ordena entre tarjetas", async () => {
    const { boceto, texto } = world.work.tasks;
    await move(boceto.id, board().columns.active);
    const [row] = await db.select().from(tasks).where(eq(tasks.id, boceto.id));
    expect(row?.columnId).toBe(board().columns.active);
    await expect(move(boceto.id, board().columns.done, texto.id)).rejects.toBeInstanceOf(Invalid);
  });

  test("un guest con edit sobre una tarea no puede situarla tras una tarjeta que no ve", async () => {
    const guest = await newAccount(db, "solo_tarea");
    await db
      .insert(member)
      .values({ organizationId: world.workspaces.foc, userId: guest.id, role: "guest" });
    const { texto, portada } = world.work.tasks;
    await db.insert(grants).values({
      userId: guest.id,
      workspaceId: world.workspaces.foc,
      resourceType: "task",
      resourceId: texto.id,
      level: "edit",
      grantedBy: world.people.owner,
    });
    const [visible] = await db.select().from(tasks).where(eq(tasks.id, portada.id));
    const before = await eventState(db);
    // Una que existe y otra que no: la misma respuesta.
    for (const after of [portada.id, crypto.randomUUID()]) {
      await expect(move(texto.id, visible!.columnId!, after, guest.id)).rejects.toBeInstanceOf(
        NotFound,
      );
    }
    expect(await eventState(db)).toEqual(before);
    await move(texto.id, visible!.columnId!, null, guest.id);
  });

  test("un guest con view no mueve (403)", async () => {
    await expect(
      move(world.work.tasks.portada.id, board().columns.active, undefined, world.people.guestView),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  test("una clave nueva no repite la de una tarjeta en la papelera", async () => {
    const { boardId, columns: c } = await addBoard(db, {
      workspaceId: world.workspaces.foc,
      projectId: world.resources.project,
    });
    const base = { workspaceId: world.workspaces.foc, boardId };
    const trashed = await addTask(db, { ...base, columnId: c.done, title: "Tirada" });
    await db
      .update(tasks)
      .set({ deletedAt: sql`now()` as unknown as string })
      .where(eq(tasks.id, trashed.id));
    const [kept] = await db.select().from(tasks).where(eq(tasks.id, trashed.id));
    const last = await addTask(db, { ...base, columnId: c.not_started, title: "Al final" });
    const first = await addTask(db, { ...base, columnId: c.not_started, title: "Al principio" });
    await move(last.id, c.done);
    await move(first.id, c.done, null);
    const positions = (
      await db.select({ position: tasks.position }).from(tasks).where(eq(tasks.columnId, c.done))
    ).map((r) => r.position);
    expect(positions).toContain(kept!.position);
    expect(new Set(positions).size).toBe(3);
  });
});
