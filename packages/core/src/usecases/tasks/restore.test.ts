import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { addTask } from "../../../test/work";
import { columns, tasks } from "../../db/schema/work";
import { Conflict, NotFound } from "../../errors";
import { restoreTask } from "./restore";
import { trashTask } from "./trash";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const state = async (ids: string[]) =>
  Object.fromEntries(
    (
      await db
        .select({
          id: tasks.id,
          deletedAt: tasks.deletedAt,
          columnId: tasks.columnId,
          position: tasks.position,
        })
        .from(tasks)
        .where(inArray(tasks.id, ids))
    ).map((row) => [row.id, row]),
  );

const family = async (title: string) => {
  const { boardId, columns: c } = world.work.boards.tablero;
  const base = { workspaceId: world.workspaces.foc, boardId };
  const parent = await addTask(db, { ...base, columnId: c.active, title });
  const one = await addTask(db, { ...base, columnId: c.active, parentId: parent.id, title: "Una" });
  const two = await addTask(db, { ...base, columnId: c.done, parentId: parent.id, title: "Dos" });
  return { parent, one, two };
};

describe("restaurar de la papelera", () => {
  test("una subtarea enviada antes que su padre no vuelve con él", async () => {
    const { parent, one, two } = await family("Con una suelta");
    const member = session(world.people.member);
    await trashTask(db, { actor: member, taskId: one.id });
    await trashTask(db, { actor: member, taskId: parent.id });
    // Sola no vuelve mientras su padre siga en la papelera.
    await expect(restoreTask(db, { actor: member, taskId: two.id })).rejects.toBeInstanceOf(
      Conflict,
    );
    await restoreTask(db, { actor: member, taskId: parent.id });
    const now = await state([parent.id, one.id, two.id]);
    expect(now[parent.id]!.deletedAt).toBeNull();
    expect(now[two.id]!.deletedAt).toBeNull();
    expect(now[one.id]!.deletedAt).not.toBeNull();
    await restoreTask(db, { actor: member, taskId: one.id });
    expect((await state([one.id]))[one.id]!.deletedAt).toBeNull();
  });

  test("deshacer solo deshace su envío, no uno posterior", async () => {
    const { parent } = await family("Va y viene");
    const input = { actor: session(world.people.member), taskId: parent.id };
    const first = await trashTask(db, input);
    // Quien llega tarde no ha enviado nada: no tiene qué deshacer.
    expect(await trashTask(db, input)).toEqual({ subtasks: 0, trashedAt: null });
    await restoreTask(db, { ...input, trashedAt: first.trashedAt! });
    const second = await trashTask(db, input);
    const seq = await eventState(db);
    for (const trashedAt of [first.trashedAt!, "", "no es una marca"]) {
      await expect(restoreTask(db, { ...input, trashedAt })).rejects.toMatchObject({
        reason: "trashed_again",
      });
    }
    expect(await eventState(db)).toEqual(seq);
    expect((await state([parent.id]))[parent.id]!.deletedAt).not.toBeNull();
    await restoreTask(db, { ...input, trashedAt: second.trashedAt! });
    expect((await state([parent.id]))[parent.id]!.deletedAt).toBeNull();
  });

  test("si su columna ya no existe, vuelve al final de la primera, y sus subtareas con ella", async () => {
    const { parent, one, two } = await family("Sin columna");
    const { columns: c } = world.work.boards.tablero;
    const owner = session(world.people.owner);
    // Una columna propia para borrarla sin tocar las del mundo.
    const [gone] = await db
      .insert(columns)
      .values({
        boardId: world.work.boards.tablero.boardId,
        name: "Efímera",
        category: "active",
        position: "zz",
      })
      .returning({ id: columns.id });
    await db
      .update(tasks)
      .set({ columnId: gone!.id })
      .where(inArray(tasks.id, [parent.id, one.id]));
    await trashTask(db, { actor: owner, taskId: parent.id });
    await db.delete(columns).where(eq(columns.id, gone!.id));
    await restoreTask(db, { actor: owner, taskId: parent.id });
    const now = await state([parent.id, one.id, two.id]);
    expect(now[parent.id]!.columnId).toBe(c.not_started);
    expect(now[one.id]!.columnId).toBe(c.not_started);
    expect(now[two.id]!.columnId).toBe(c.done);
    const others = await db
      .select({ position: tasks.position })
      .from(tasks)
      .where(eq(tasks.columnId, c.not_started));
    expect(others.every((o) => o.position <= now[parent.id]!.position)).toBe(true);
  });

  test("idor.restore-task-of-other-workspace: por UUID o por clave, no existe", async () => {
    const { factura } = world.work.tasks;
    await trashTask(db, { actor: session(world.people.outsider), taskId: factura.id });
    for (const ref of [factura.id, `OTR-${factura.number}`]) {
      const before = await eventState(db);
      for (const run of [restoreTask, trashTask]) {
        await expect(
          run(db, { actor: session(world.people.owner), taskId: ref }),
        ).rejects.toBeInstanceOf(NotFound);
      }
      expect(await eventState(db)).toEqual(before);
    }
  });

  test("hija y padre enviados por separado en una misma transacción no vuelven juntos", async () => {
    const { parent, one } = await family("Misma transacción");
    const member = session(world.people.member);
    await db.transaction(async (tx) => {
      await trashTask(tx, { actor: member, taskId: one.id });
      await trashTask(tx, { actor: member, taskId: parent.id });
    });
    await restoreTask(db, { actor: member, taskId: parent.id });
    const now = await state([parent.id, one.id]);
    expect(now[parent.id]!.deletedAt).toBeNull();
    expect(now[one.id]!.deletedAt).not.toBeNull();
  });

  test("una subtarea sola sin columna vuelve a la primera del tablero, no a la de su padre", async () => {
    const { one } = await family("Hija sin columna");
    const { columns: c, boardId } = world.work.boards.tablero;
    const owner = session(world.people.owner);
    const [gone] = await db
      .insert(columns)
      .values({ boardId, name: "Efímera 2", category: "active", position: "zz" })
      .returning({ id: columns.id });
    await db.update(tasks).set({ columnId: gone!.id }).where(eq(tasks.id, one.id));
    await trashTask(db, { actor: owner, taskId: one.id });
    await db.delete(columns).where(eq(columns.id, gone!.id));
    await restoreTask(db, { actor: owner, taskId: one.id });
    // Su padre está en «En progreso»; ella vuelve a la primera, «Por hacer».
    expect((await state([one.id]))[one.id]!.columnId).toBe(c.not_started);
  });
});
