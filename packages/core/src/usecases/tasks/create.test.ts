import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session, token } from "../../../test/invitations";
import type { Actor } from "../../auth/can";
import { organization } from "../../db/schema/auth";
import { events } from "../../db/schema/events";
import { projects, tasks } from "../../db/schema/work";
import { Conflict, Forbidden, Invalid, NotFound } from "../../errors";
import { createTask, type CreateTaskInput } from "./create";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const board = () => world.work.boards.tablero;
const create = (input: Partial<CreateTaskInput> & { userId?: string }) => {
  const { userId, ...rest } = input;
  return createTask(db, {
    actor: session(userId ?? world.people.member),
    boardId: board().boardId,
    title: "Tarea",
    ...rest,
  });
};
const row = async (taskId: string) =>
  (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]!;
const nextNumber = async () =>
  (
    await db
      .select({ next: organization.nextTaskNumber })
      .from(organization)
      .where(eq(organization.id, world.workspaces.foc))
  )[0]!.next;

describe("crear tarea", () => {
  test("un member la crea con la clave siguiente, en la primera columna y al final", async () => {
    const number = await nextNumber();
    const created = await expectEmits(
      db,
      createTask,
      {
        actor: session(world.people.member),
        boardId: board().boardId,
        title: "  Revisar   la portada ",
        priority: "high",
        dueDate: "2027-01-15",
        dueTime: "09:30",
        estimateMinutes: 90,
      },
      ["task.created"],
    );
    expect(created).toMatchObject({ key: `FOC-${number}`, number });
    expect(await nextNumber()).toBe(number + 1);
    const stored = await row(created.taskId);
    expect(stored).toMatchObject({
      title: "Revisar la portada",
      columnId: board().columns.not_started,
      parentId: null,
      priority: "high",
      dueDate: "2027-01-15",
      estimateMinutes: 90,
      createdBy: world.people.member,
    });
    expect(stored.dueTime?.slice(0, 5)).toBe("09:30");
    const second = await create({ columnId: board().columns.not_started });
    expect(second.number).toBe(number + 1);
    expect((await row(second.taskId)).position > stored.position).toBe(true);
  });

  test("una subtarea va al tablero del padre, tras sus hermanas", async () => {
    const created = await create({
      parentId: world.work.tasks.portada.id,
      columnId: board().columns.active,
    });
    const stored = await row(created.taskId);
    const boceto = await row(world.work.tasks.boceto.id);
    expect(stored).toMatchObject({
      parentId: world.work.tasks.portada.id,
      boardId: board().boardId,
    });
    expect(stored.position > boceto.position).toBe(true);
  });

  test("idor.subtask-parent-from-other-board: un padre de otro tablero o workspace no existe", async () => {
    const { tasks: t } = world.work;
    for (const parentId of [t.anuncio.id, t.nomina.id, t.factura.id, crypto.randomUUID(), "x"]) {
      const before = await eventState(db);
      const number = await nextNumber();
      await expect(create({ userId: world.people.owner, parentId })).rejects.toBeInstanceOf(
        NotFound,
      );
      expect(await eventState(db)).toEqual(before);
      expect(await nextNumber()).toBe(number);
    }
  });

  test("tasks.subtask-single-level: una subtarea no tiene subtareas", async () => {
    await expect(create({ parentId: world.work.tasks.boceto.id })).rejects.toBeInstanceOf(Invalid);
    // La base también lo impide, aunque el caso de uso fallara.
    await expect(
      db.insert(tasks).values({
        workspaceId: world.workspaces.foc,
        number: 9000,
        boardId: board().boardId,
        columnId: board().columns.not_started,
        parentId: world.work.tasks.boceto.id,
        title: "Nieta",
        position: "a0",
      }),
    ).rejects.toThrow();
  });

  test("una columna de otro tablero no existe; sin columna indicada usa la primera", async () => {
    await expect(
      create({ columnId: world.work.boards.campana.columns.done }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  test("guests: con edit de proyecto crea; con view, 403; con grant de tarea no ve el tablero (404)", async () => {
    await create({ userId: world.people.guestEdit, title: "Del guest" });
    await expect(create({ userId: world.people.guestView })).rejects.toBeInstanceOf(Forbidden);
    await expect(
      create({ userId: world.people.guestComment, parentId: world.work.tasks.portada.id }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(create({ userId: world.people.outsider })).rejects.toBeInstanceOf(NotFound);
  });

  test("con un token de escritura, sí; con uno de solo lectura, 403", async () => {
    await createTask(db, {
      actor: token(world.people.member),
      boardId: board().boardId,
      title: "CLI",
    });
    await expect(
      createTask(db, {
        actor: { ...token(world.people.member), scopes: ["read"] } as Actor,
        boardId: board().boardId,
        title: "CLI",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  test("fechas incoherentes o inexistentes son Invalid", async () => {
    for (const fields of [
      { startTime: "09:00" },
      { dueTime: "09:00" },
      { startDate: "2027-02-01", dueDate: "2027-01-31" },
      { startDate: "2027-01-31", startTime: "18:00", dueDate: "2027-01-31", dueTime: "09:00" },
      { dueDate: "2027-02-29" },
      { startDate: "0000-01-01" },
      { dueDate: "2027-1-5" },
      { dueDate: "2027-01-05", dueTime: "24:00" },
      { estimateMinutes: -1 },
      { estimateMinutes: 1.5 },
      { priority: "critical" },
    ]) {
      await expect(create(fields as Partial<CreateTaskInput>)).rejects.toBeInstanceOf(Invalid);
    }
  });

  test("en un proyecto archivado no se crean tareas", async () => {
    await db
      .update(projects)
      .set({ archivedAt: sql`now()` as unknown as string })
      .where(eq(projects.id, world.spare.focProject));
    await expect(
      create({ userId: world.people.owner, boardId: world.work.boards.interno.boardId }),
    ).rejects.toBeInstanceOf(Conflict);
  });
});

describe("adv.unicode.titles", () => {
  const family = "👨‍👩‍👧‍👦";
  test.each([
    ["200 emoji de familia (11 unidades cada uno)", family.repeat(200)],
    ["200 «é» con acento combinante", "e\u0301".repeat(200)],
    ["texto de derecha a izquierda", "مرحبا بالعالم"],
    ["unión de ancho cero dentro de un emoji", "Equipo 👩‍💻"],
  ])("se acepta: %s", async (_, title) => {
    const created = await create({ title });
    const [event] = await db
      .select({ payload: events.payload })
      .from(events)
      .where(eq(events.taskId, created.taskId));
    expect((event?.payload as { title: string }).title).toBe(title);
  });

  test.each([
    ["201 grafemas", "x".repeat(201)],
    ["201 emoji de familia", family.repeat(201)],
    ["un grafema con 40 marcas combinantes", `e${"\u0301".repeat(40)}`],
    ["solo espacios de ancho cero", "\u200B\u200B"],
    ["solo un selector de variante", "\uFE0F"],
    ["un millón de espacios alrededor de una letra", `${" ".repeat(1_000_000)}a`],
    ["marca de inversión de dirección", "factura\u202Eexe.pdf"],
    ["NUL", "a\u0000b"],
    ["surrogate suelto", "a\uD800"],
  ])("se rechaza: %s", async (_, title) => {
    await expect(create({ title })).rejects.toBeInstanceOf(Invalid);
  });
});
