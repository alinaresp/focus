// tasks.subtask-single-level con transacciones concurrentes (Postgres real, TRD D29): dos cambios
// que por separado son válidos no pueden dejar, juntos, una subtarea de una subtarea.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { pgFailure, SQLSTATE } from "../../test/db";
import { createPgTestDb, waitForBackend } from "../../test/pg";
import { addBoard, addProject, addTask, type BoardColumns } from "../../test/work";
import { member, organization, user } from "./schema/auth";
import { tasks } from "./schema/work";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let workspaceId: string;
let board: { boardId: string; columns: BoardColumns };

beforeAll(async () => {
  db = await createPgTestDb();
  const [owner] = await db
    .insert(user)
    .values({ name: "jefa", email: "jefa@foco.test", handle: "jefa", emailVerified: true })
    .returning({ id: user.id });
  workspaceId = await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(organization)
      .values({ name: "Niveles", slug: "niveles", key: "NIV" })
      .returning({ id: organization.id });
    await tx.insert(member).values({ organizationId: ws!.id, userId: owner!.id, role: "owner" });
    return ws!.id;
  });
  const projectId = await addProject(db, { workspaceId });
  board = await addBoard(db, { workspaceId, projectId });
});
afterAll(async () => {
  await db.close();
});

const newTask = async (parentId?: string) =>
  (
    await addTask(db, {
      workspaceId,
      boardId: board.boardId,
      columnId: board.columns.not_started,
      ...(parentId === undefined ? {} : { parentId }),
    })
  ).id;

/** Ninguna tarea tiene un padre que a su vez tenga padre. */
async function expectSingleLevel() {
  const result = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM tasks child JOIN tasks parent ON parent.id = child.parent_id
    WHERE parent.parent_id IS NOT NULL`);
  expect(result.rows[0]?.n).toBe(0);
}

/**
 * `first` hace su cambio y espera, con la transacción abierta, a que `second` quede bloqueada por
 * ella; entonces confirma. Devuelve el error de Postgres de cada una (o `undefined`). Si `second`
 * no llega a bloquearse, libera `first` igualmente y el test falla con ese motivo.
 */
async function race(
  first: (tx: typeof db) => Promise<unknown>,
  second: (tx: typeof db) => Promise<unknown>,
  secondIsolation: "read committed" | "repeatable read" = "read committed",
) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const firstDone = new Promise<void>((resolve) => {
    started = resolve;
  });
  const a = pgFailure(() =>
    db.transaction(async (tx) => {
      await first(tx as unknown as typeof db);
      started();
      await gate;
    }),
  );
  // Si la primera falla antes de llegar a la puerta, su error es el resultado del test.
  const early = await Promise.race([
    firstDone.then(() => undefined),
    a.then((failure) => ({ failure })),
  ]);
  if (early !== undefined)
    throw new Error(`la primera transacción terminó antes: ${JSON.stringify(early.failure)}`);
  const b = pgFailure(() =>
    db.transaction((tx) => second(tx as unknown as typeof db), {
      isolationLevel: secondIsolation,
    }),
  );
  try {
    await waitForBackend(db, "transactionid");
  } finally {
    release();
  }
  return Promise.all([a, b]);
}

const SINGLE_LEVEL = { code: SQLSTATE.checkViolation, constraint: "tasks_single_level" };

test("A pasa a subtarea de C mientras B pasa a subtarea de A: la segunda se rechaza", async () => {
  const [a, b, c] = [await newTask(), await newTask(), await newTask()];
  const [first, second] = await race(
    (tx) => tx.update(tasks).set({ parentId: c }).where(eq(tasks.id, a)),
    (tx) => tx.update(tasks).set({ parentId: a }).where(eq(tasks.id, b)),
  );
  expect(first).toBeUndefined();
  expect(second).toEqual(SINGLE_LEVEL);
  await expectSingleLevel();
});

test("B pasa a subtarea de A mientras A pasa a subtarea de C: la segunda se rechaza", async () => {
  const [a, b, c] = [await newTask(), await newTask(), await newTask()];
  const [first, second] = await race(
    (tx) => tx.update(tasks).set({ parentId: a }).where(eq(tasks.id, b)),
    (tx) => tx.update(tasks).set({ parentId: c }).where(eq(tasks.id, a)),
  );
  expect(first).toBeUndefined();
  expect(second).toEqual(SINGLE_LEVEL);
  await expectSingleLevel();
});

test("igual en REPEATABLE READ, que no vería la subtarea nueva: la segunda falla", async () => {
  const [a, b, c] = [await newTask(), await newTask(), await newTask()];
  const [first, second] = await race(
    (tx) => tx.update(tasks).set({ parentId: a }).where(eq(tasks.id, b)),
    (tx) => tx.update(tasks).set({ parentId: c }).where(eq(tasks.id, a)),
    "repeatable read",
  );
  expect(first).toBeUndefined();
  expect(second?.code).toBe("40001");
  await expectSingleLevel();
});

test("crear una subtarea de A mientras A pasa a subtarea de C: la segunda se rechaza", async () => {
  const [a, c] = [await newTask(), await newTask()];
  const [first, second] = await race(
    (tx) =>
      addTask(tx, {
        workspaceId,
        boardId: board.boardId,
        columnId: board.columns.not_started,
        parentId: a,
      }),
    (tx) => tx.update(tasks).set({ parentId: c }).where(eq(tasks.id, a)),
  );
  expect(first).toBeUndefined();
  expect(second).toEqual(SINGLE_LEVEL);
  await expectSingleLevel();
});

test("una subtarea de una tarea que otra transacción aún no confirmó se rechaza", async () => {
  const a = await newTask();
  const pendingId = crypto.randomUUID();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let inserted!: () => void;
  const insertedPromise = new Promise<void>((resolve) => {
    inserted = resolve;
  });
  const first = db.transaction(async (tx) => {
    await tx.insert(tasks).values({
      id: pendingId,
      workspaceId,
      number: 9000,
      boardId: board.boardId,
      columnId: board.columns.not_started,
      parentId: a,
      title: "Pendiente",
      position: "a0",
    });
    inserted();
    await gate;
  });
  let second;
  try {
    const early = await Promise.race([insertedPromise.then(() => false), first.then(() => true)]);
    if (early) throw new Error("la primera transacción terminó antes de insertar");
    // Si la base esperara a la otra transacción en vez de rechazar, el límite lo corta.
    second = await pgFailure(() =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL statement_timeout = '2s'`);
        await addTask(tx, {
          workspaceId,
          boardId: board.boardId,
          columnId: board.columns.not_started,
          parentId: pendingId,
        });
      }),
    );
  } finally {
    release();
    await first;
  }
  expect(second).toEqual({
    code: SQLSTATE.foreignKeyViolation,
    constraint: "tasks_parent_same_board_fk",
  });
  expect(await db.select().from(tasks).where(eq(tasks.parentId, a))).toHaveLength(1);
  await expectSingleLevel();
});
