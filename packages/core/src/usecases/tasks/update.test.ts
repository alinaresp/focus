import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, desc, eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { events } from "../../db/schema/events";
import { tasks } from "../../db/schema/work";
import { Conflict, Forbidden, Invalid, NotFound } from "../../errors";
import type { TaskFields } from "../../schemas/task";
import { updateTask } from "./update";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

const update = (taskId: string, changes: TaskFields, userId = world.people.member) =>
  updateTask(db, { actor: session(userId), taskId, changes });
const row = async (taskId: string) =>
  (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]!;

describe("editar tarea", () => {
  test("cambia solo lo indicado y el evento lleva solo los cambios", async () => {
    const taskId = world.work.tasks.portada.id;
    await expectEmits(
      db,
      updateTask,
      {
        actor: session(world.people.member),
        taskId,
        changes: { title: "Portada nueva", dueDate: "2027-03-01", dueTime: "18:00" },
      },
      ["task.updated"],
    );
    expect(await row(taskId)).toMatchObject({ title: "Portada nueva", dueDate: "2027-03-01" });
    const [event] = await db
      .select({ payload: events.payload })
      .from(events)
      .where(and(eq(events.type, "task.updated"), eq(events.taskId, taskId)));
    expect(event?.payload).toEqual({
      title: "Portada nueva",
      changes: { title: "Portada nueva", dueDate: "2027-03-01", dueTime: "18:00" },
    });
  });

  test("null borra un valor; no se puede quitar el día y dejar la hora", async () => {
    const taskId = world.work.tasks.portada.id;
    await update(taskId, { dueDate: "2027-04-01", dueTime: "10:00" });
    await expect(update(taskId, { dueDate: null })).rejects.toBeInstanceOf(Invalid);
    await update(taskId, { dueDate: null, dueTime: null, priority: "urgent" });
    expect(await row(taskId)).toMatchObject({ dueDate: null, dueTime: null, priority: "urgent" });
  });

  test("el inicio no va después del vencimiento, contando lo que ya tiene", async () => {
    const taskId = world.work.tasks.texto.id;
    await update(taskId, { dueDate: "2027-05-10" });
    await expect(update(taskId, { startDate: "2027-05-11" })).rejects.toBeInstanceOf(Invalid);
    await update(taskId, { startDate: "2027-05-10", startTime: "08:00" });
  });

  test("guardar los mismos valores no escribe ni emite; el evento solo lleva lo que cambió", async () => {
    const taskId = world.work.tasks.texto.id;
    await update(taskId, { priority: "medium", estimateMinutes: 30 });
    const before = await eventState(db);
    expect(await update(taskId, { priority: "medium", estimateMinutes: 30 })).toEqual({
      changed: false,
    });
    expect(await eventState(db)).toEqual(before);
    await update(taskId, { priority: "medium", estimateMinutes: 45 });
    const [last] = await db
      .select({ payload: events.payload })
      .from(events)
      .where(and(eq(events.type, "task.updated"), eq(events.taskId, taskId)))
      .orderBy(desc(events.seq))
      .limit(1);
    expect(last?.payload).toEqual({ title: "Texto", changes: { estimateMinutes: 45 } });
  });

  test("la descripción no viaja en el evento, aunque sea larga", async () => {
    const taskId = world.work.tasks.texto.id;
    await update(taskId, { descriptionMd: "😀".repeat(20_000) });
    expect((await row(taskId)).descriptionMd).toHaveLength(40_000);
    const [last] = await db
      .select({ payload: events.payload })
      .from(events)
      .where(and(eq(events.type, "task.updated"), eq(events.taskId, taskId)))
      .orderBy(desc(events.seq))
      .limit(1);
    expect(last?.payload).toEqual({ title: "Texto", changes: { descriptionChanged: true } });
  });

  test("sin cambios o con un campo desconocido, Invalid", async () => {
    await expect(update(world.work.tasks.portada.id, {})).rejects.toBeInstanceOf(Invalid);
    await expect(
      update(world.work.tasks.portada.id, { boardId: "x" } as unknown as TaskFields),
    ).rejects.toBeInstanceOf(Invalid);
  });

  test("permisos: guest con edit de proyecto sí; con view o comment, 403; de otro workspace, 404", async () => {
    const taskId = world.work.tasks.portada.id;
    await update(taskId, { priority: "low" }, world.people.guestEdit);
    for (const guest of [world.people.guestView, world.people.guestComment]) {
      const before = await eventState(db);
      await expect(update(taskId, { priority: "high" }, guest)).rejects.toBeInstanceOf(Forbidden);
      expect(await eventState(db)).toEqual(before);
    }
    await expect(
      update(world.work.tasks.factura.id, { priority: "high" }, world.people.owner),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(update(crypto.randomUUID(), { priority: "high" })).rejects.toBeInstanceOf(
      NotFound,
    );
  });

  test("una tarea en la papelera no se edita", async () => {
    const taskId = world.work.tasks.nomina.id;
    await db
      .update(tasks)
      .set({ deletedAt: sql`now()` as unknown as string })
      .where(eq(tasks.id, taskId));
    await expect(update(taskId, { priority: "high" }, world.people.owner)).rejects.toBeInstanceOf(
      Conflict,
    );
  });
});
