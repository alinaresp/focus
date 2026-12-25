// Dos personas editan la misma tarea a la vez (Postgres real): lo de cada una se guarda si son datos
// distintos, y quien reescribe una descripción que otra persona cambió entretanto se entera antes.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { session } from "../../../test/invitations";
import { createPgTestDb, waitForBackend } from "../../../test/pg";
import { addBoard, addProject, addTask } from "../../../test/work";
import { member, organization, user } from "../../db/schema/auth";
import { events } from "../../db/schema/events";
import { tasks } from "../../db/schema/work";
import { Conflict, Invalid } from "../../errors";
import type { TaskFields } from "../../schemas/task";
import { updateTask } from "./update";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let owner: string;
let workspaceId: string;
let board: Awaited<ReturnType<typeof addBoard>>;
beforeAll(async () => {
  db = await createPgTestDb({ max: 6 });
  const [row] = await db
    .insert(user)
    .values({ name: "jefa", email: "jefa@foco.test", handle: "jefa", emailVerified: true })
    .returning({ id: user.id });
  owner = row!.id;
  const [ws] = await db.transaction(async (tx) => {
    const created = await tx
      .insert(organization)
      .values({ name: "Ediciones", slug: "ediciones", key: "EDI" })
      .returning({ id: organization.id });
    await tx
      .insert(member)
      .values({ organizationId: created[0]!.id, userId: owner, role: "owner" });
    return created;
  });
  workspaceId = ws!.id;
  board = await addBoard(db, { workspaceId, projectId: await addProject(db, { workspaceId }) });
  // Una pausa en cada UPDATE: la segunda edición llega siempre con la primera a medias.
  await db.execute(sql`CREATE FUNCTION test_slow_task() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.3); RETURN NEW; END $$`);
  await db.execute(sql`CREATE TRIGGER test_slow_task BEFORE UPDATE ON tasks
    FOR EACH ROW EXECUTE FUNCTION test_slow_task()`);
});
afterAll(async () => {
  await db.close();
});

const newTask = () =>
  addTask(db, { workspaceId, boardId: board.boardId, columnId: board.columns.active });
const stored = async (taskId: string) => {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  return row!;
};
type Edit = { changes: TaskFields; expected?: { descriptionMd: string } };

/** La segunda se envía con la primera esperando dentro de su UPDATE. */
async function together(taskId: string, first: Edit, second: Edit) {
  const actor = session(owner);
  const one = updateTask(db, { actor, taskId, ...first });
  await waitForBackend(db, "PgSleep");
  const two = updateTask(db, { actor, taskId, ...second });
  return Promise.allSettled([one, two]);
}

test("race.edit-different-fields: quedan los dos cambios, cada uno con su evento", async () => {
  const { id } = await newTask();
  const results = await together(
    id,
    { changes: { title: "Otro título", dueDate: "2026-12-30" } },
    { changes: { descriptionMd: "Texto", startDate: "2026-12-20" } },
  );
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
  expect(await stored(id)).toMatchObject({
    title: "Otro título",
    dueDate: "2026-12-30",
    descriptionMd: "Texto",
    startDate: "2026-12-20",
  });
  const updates = await db.select().from(events).where(eq(events.taskId, id));
  expect(updates.map((event) => event.type)).toEqual(["task.updated", "task.updated"]);
});

test("race.edit-different-fields: dos fechas que juntas no valen: la segunda se rechaza", async () => {
  const { id } = await newTask();
  const [first, second] = await together(
    id,
    { changes: { dueDate: "2026-12-10" } },
    { changes: { startDate: "2026-12-20" } },
  );
  expect(first!.status).toBe("fulfilled");
  expect((second as PromiseRejectedResult).reason).toBeInstanceOf(Invalid);
  expect(await stored(id)).toMatchObject({ dueDate: "2026-12-10", startDate: null });
});

test("race.edit-same-description: la segunda no tapa la primera sin saberlo", async () => {
  const { id } = await newTask();
  const expected = { descriptionMd: "" };
  const [first, second] = await together(
    id,
    { changes: { descriptionMd: "La de Ana" }, expected },
    { changes: { descriptionMd: "La de Bruno", title: "Tampoco" }, expected },
  );
  expect(first!.status).toBe("fulfilled");
  const { reason } = second as PromiseRejectedResult;
  expect(reason).toBeInstanceOf(Conflict);
  expect((reason as Conflict).reason).toBe("description_changed");
  // Nada de la segunda: ni lo que no chocaba.
  const after = await stored(id);
  expect(after.descriptionMd).toBe("La de Ana");
  expect(after.title).not.toBe("Tampoco");

  // Quien la ha visto y decide reemplazarla, puede; y escribir lo mismo no es un choque.
  const actor = session(owner);
  expect(
    await updateTask(db, {
      actor,
      taskId: id,
      changes: { descriptionMd: "La de Ana" },
      expected,
    }),
  ).toEqual({ changed: false });
  await updateTask(db, {
    actor,
    taskId: id,
    changes: { descriptionMd: "Las dos" },
    expected: { descriptionMd: "La de Ana" },
  });
  expect((await stored(id)).descriptionMd).toBe("Las dos");
});
