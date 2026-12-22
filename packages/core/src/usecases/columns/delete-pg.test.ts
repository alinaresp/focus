// race.move-and-delete-column-concurrently (Postgres real): mover una tarea a una columna mientras
// se borra la deja siempre en una columna que existe. Hasta F1-T06 el movimiento es la escritura
// que hará `moveTask` (cambiar `column_id`), sin el bloqueo del tablero que añadirá: lo que se prueba
// es que el borrado aguanta incluso a un escritor que no lo toma.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { session } from "../../../test/invitations";
import { createPgTestDb, waitForBackend } from "../../../test/pg";
import { addBoard, addProject, addTask } from "../../../test/work";
import { member, organization, user } from "../../db/schema/auth";
import { tasks } from "../../db/schema/work";
import { deleteColumn } from "./delete";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let owner: string;
let workspaceId: string;
let projectId: string;
beforeAll(async () => {
  db = await createPgTestDb();
  const [row] = await db
    .insert(user)
    .values({ name: "jefa", email: "jefa@foco.test", handle: "jefa", emailVerified: true })
    .returning({ id: user.id });
  owner = row!.id;
  workspaceId = await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(organization)
      .values({ name: "Columnas", slug: "columnas", key: "COL" })
      .returning({ id: organization.id });
    await tx.insert(member).values({ organizationId: ws!.id, userId: owner, role: "owner" });
    return ws!.id;
  });
  projectId = await addProject(db, { workspaceId });
});
afterAll(async () => {
  await db.close();
});

async function scenario() {
  const board = await addBoard(db, { workspaceId, projectId });
  const task = await addTask(db, {
    workspaceId,
    boardId: board.boardId,
    columnId: board.columns.not_started,
  });
  return { ...board, taskId: task.id };
}

const columnOf = async (taskId: string) =>
  (await db.select({ columnId: tasks.columnId }).from(tasks).where(eq(tasks.id, taskId)))[0]
    ?.columnId;

test("el movimiento confirma primero: el borrado lo espera y traslada la tarea al destino", async () => {
  const { columns: c, taskId } = await scenario();
  const moving = db.transaction(async (tx) => {
    await tx.update(tasks).set({ columnId: c.active, position: "b0" }).where(eq(tasks.id, taskId));
    await tx.execute(sql`SELECT pg_sleep(0.3)`);
  });
  await waitForBackend(db, "PgSleep");
  const deleting = deleteColumn(db, {
    actor: session(owner),
    columnId: c.active,
    targetColumnId: c.done,
  });
  const [moved, deleted] = await Promise.allSettled([moving, deleting]);
  expect(moved.status).toBe("fulfilled");
  expect(deleted).toEqual({ status: "fulfilled", value: { movedTasks: 1 } });
  expect(await columnOf(taskId)).toBe(c.done);
});

test("el borrado confirma primero: el movimiento falla y la tarea sigue en su columna", async () => {
  const { columns: c, taskId } = await scenario();
  await db.execute(sql`CREATE FUNCTION test_slow_column() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.3); RETURN OLD; END $$`);
  await db.execute(sql`CREATE TRIGGER test_slow_column BEFORE DELETE ON columns
    FOR EACH ROW EXECUTE FUNCTION test_slow_column()`);
  let results: PromiseSettledResult<unknown>[];
  try {
    const deleting = deleteColumn(db, {
      actor: session(owner),
      columnId: c.active,
      targetColumnId: c.done,
    });
    await waitForBackend(db, "PgSleep");
    const moving = db
      .update(tasks)
      .set({ columnId: c.active, position: "b0" })
      .where(eq(tasks.id, taskId));
    results = await Promise.allSettled([deleting, moving]);
  } finally {
    await db.execute(sql`DROP TRIGGER test_slow_column ON columns`);
    await db.execute(sql`DROP FUNCTION test_slow_column()`);
  }
  expect(results[0]).toEqual({ status: "fulfilled", value: { movedTasks: 0 } });
  expect(results[1]!.status).toBe("rejected");
  expect(await columnOf(taskId)).toBe(c.not_started);
});
