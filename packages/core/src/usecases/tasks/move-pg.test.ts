// Mover y transferir con transacciones concurrentes (Postgres real, TRD D47).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { session } from "../../../test/invitations";
import { createPgTestDb, waitForBackend } from "../../../test/pg";
import { pgWorkspace } from "../../../test/pg-workspace";
import { addBoard, addTask } from "../../../test/work";
import { events } from "../../db/schema/events";
import { tasks } from "../../db/schema/work";
import { Conflict, Invalid, NotFound } from "../../errors";
import { createTask } from "./create";
import { moveTask } from "./move";
import { transferTask } from "./transfer";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let ws: Awaited<ReturnType<typeof pgWorkspace>>;
beforeAll(async () => {
  db = await createPgTestDb({ max: 10 });
  ws = await pgWorkspace(db, "MOV");
});
afterAll(async () => {
  await db.close();
});

const actor = () => session(ws.ownerId);
const newBoard = () => addBoard(db, { workspaceId: ws.workspaceId, projectId: ws.projectId });
const task = (boardId: string, columnId: string, title = "Tarea") =>
  addTask(db, { workspaceId: ws.workspaceId, boardId, columnId, title });

/** Una pausa en cada UPDATE de tareas, para abrir la ventana entre dos transacciones. */
async function slowTaskUpdates<T>(run: () => Promise<T>): Promise<T> {
  await db.execute(sql`CREATE FUNCTION test_slow_task() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.3); RETURN NEW; END $$`);
  await db.execute(sql`CREATE TRIGGER test_slow_task BEFORE UPDATE ON tasks
    FOR EACH ROW EXECUTE FUNCTION test_slow_task()`);
  try {
    return await run();
  } finally {
    await db.execute(sql`DROP TRIGGER test_slow_task ON tasks`);
    await db.execute(sql`DROP FUNCTION test_slow_task()`);
  }
}

const cards = async (columnId: string) =>
  db
    .select({ id: tasks.id, position: tasks.position })
    .from(tasks)
    .where(and(eq(tasks.columnId, columnId), isNull(tasks.parentId)))
    .orderBy(asc(tasks.position));

test("race.concurrent-moves-same-slot: dos sueltan tras la misma tarjeta y no repiten clave", async () => {
  const { boardId, columns: c } = await newBoard();
  const anchor = await task(boardId, c.active, "Ancla");
  const tail = await task(boardId, c.active, "Cola");
  const one = await task(boardId, c.not_started, "Una");
  const two = await task(boardId, c.not_started, "Dos");
  const results = await slowTaskUpdates(async () => {
    const first = moveTask(db, {
      actor: actor(),
      taskId: one.id,
      columnId: c.active,
      afterTaskId: anchor.id,
    });
    await waitForBackend(db, "PgSleep");
    const second = moveTask(db, {
      actor: actor(),
      taskId: two.id,
      columnId: c.active,
      afterTaskId: anchor.id,
    });
    return Promise.allSettled([first, second]);
  });
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
  const order = await cards(c.active);
  expect(new Set(order.map((card) => card.position)).size).toBe(4);
  expect(order[0]!.id).toBe(anchor.id);
  expect(order.at(-1)!.id).toBe(tail.id);
  expect(
    order
      .slice(1, 3)
      .map((card) => card.id)
      .sort(),
  ).toEqual([one.id, two.id].sort());
});

test("race.transfer-and-move-concurrently: transferir primero; el movimiento ve que cambió", async () => {
  const source = await newBoard();
  const target = await newBoard();
  const moved = await task(source.boardId, source.columns.not_started);
  const results = await slowTaskUpdates(async () => {
    const transferring = transferTask(db, {
      actor: actor(),
      taskId: moved.id,
      boardId: target.boardId,
    });
    await waitForBackend(db, "PgSleep");
    const moving = moveTask(db, {
      actor: actor(),
      taskId: moved.id,
      columnId: source.columns.done,
    });
    return Promise.allSettled([transferring, moving]);
  });
  expect(results[0]!.status).toBe("fulfilled");
  expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(Conflict);
  const [row] = await db.select().from(tasks).where(eq(tasks.id, moved.id));
  expect(row).toMatchObject({ boardId: target.boardId, columnId: target.columns.not_started });
  const kinds = await db
    .select({ type: events.type })
    .from(events)
    .where(eq(events.taskId, moved.id))
    .orderBy(asc(events.seq));
  expect(kinds.map((k) => k.type)).toEqual(["task.transferred"]);
});

test("race.transfer-and-move-concurrently: mover primero; la transferencia lo lleva con él", async () => {
  const source = await newBoard();
  const target = await newBoard();
  const moved = await task(source.boardId, source.columns.not_started);
  const results = await slowTaskUpdates(async () => {
    const moving = moveTask(db, {
      actor: actor(),
      taskId: moved.id,
      columnId: source.columns.done,
    });
    await waitForBackend(db, "PgSleep");
    const transferring = transferTask(db, {
      actor: actor(),
      taskId: moved.id,
      boardId: target.boardId,
    });
    return Promise.allSettled([moving, transferring]);
  });
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
  const [row] = await db.select().from(tasks).where(eq(tasks.id, moved.id));
  // Estaba en «Hecho» al transferirla: va a la columna de esa categoría.
  expect(row).toMatchObject({ boardId: target.boardId, columnId: target.columns.done });
  const kinds = await db
    .select({ type: events.type })
    .from(events)
    .where(eq(events.taskId, moved.id))
    .orderBy(asc(events.seq));
  expect(kinds.map((k) => k.type)).toEqual(["task.moved", "task.transferred"]);
});

test("race.create-subtask-while-transferring-parent: el alta espera y ve el tablero nuevo", async () => {
  const source = await newBoard();
  const target = await newBoard();
  const parent = await task(source.boardId, source.columns.not_started, "Padre");
  // Otra transacción retiene la columna destino: la transferencia se para con el padre ya
  // bloqueado, y el alta de la subtarea llega en ese hueco.
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let locked!: () => void;
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const holder = db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT 1 FROM columns WHERE id = ${target.columns.not_started} FOR UPDATE`,
    );
    locked();
    await held;
  });
  await ready;
  const transferring = transferTask(db, {
    actor: actor(),
    taskId: parent.id,
    boardId: target.boardId,
  });
  let creating: Promise<unknown> | undefined;
  try {
    await waitForBackend(db, "transactionid");
    creating = createTask(db, {
      actor: actor(),
      boardId: source.boardId,
      parentId: parent.id,
      title: "Hija",
    });
    await waitForBackend(db, "transactionid", 2);
  } finally {
    // Aunque falle una espera: si no, la transacción retenida dejaría colgado el cierre.
    release();
    await holder;
  }
  const results = await Promise.allSettled([transferring, creating]);
  expect(results[0]!.status).toBe("fulfilled");
  // El padre ya no está en el tablero de origen: no hay interbloqueo, sino un «no existe».
  expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(NotFound);
  const children = await db.select().from(tasks).where(eq(tasks.parentId, parent.id));
  expect(children).toHaveLength(0);
});

test("race.create-subtask-then-transfer: la transferencia espera y se la lleva", async () => {
  const source = await newBoard();
  const target = await newBoard();
  const parent = await task(source.boardId, source.columns.not_started, "Padre");
  await db.execute(sql`CREATE FUNCTION test_slow_insert() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.3); RETURN NEW; END $$`);
  await db.execute(sql`CREATE TRIGGER test_slow_insert BEFORE INSERT ON tasks
    FOR EACH ROW EXECUTE FUNCTION test_slow_insert()`);
  let results: PromiseSettledResult<unknown>[];
  try {
    const creating = createTask(db, {
      actor: actor(),
      boardId: source.boardId,
      parentId: parent.id,
      title: "Hija",
    });
    await waitForBackend(db, "PgSleep");
    const transferring = transferTask(db, {
      actor: actor(),
      taskId: parent.id,
      boardId: target.boardId,
    });
    results = await Promise.allSettled([creating, transferring]);
  } finally {
    await db.execute(sql`DROP TRIGGER test_slow_insert ON tasks`);
    await db.execute(sql`DROP FUNCTION test_slow_insert()`);
  }
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
  const children = await db.select().from(tasks).where(eq(tasks.parentId, parent.id));
  expect(children).toHaveLength(1);
  expect(children[0]!.boardId).toBe(target.boardId);
});

test("un padre ajeno bloqueado por otra transacción da NotFound sin esperarla (TRD D49)", async () => {
  const other = await pgWorkspace(db, "AJE");
  const foreignBoard = await addBoard(db, {
    workspaceId: other.workspaceId,
    projectId: other.projectId,
  });
  const foreign = await addTask(db, {
    workspaceId: other.workspaceId,
    boardId: foreignBoard.boardId,
    columnId: foreignBoard.columns.not_started,
    title: "Ajena",
  });
  const mine = await newBoard();
  const sibling = await newBoard();
  const otherBoard = await task(sibling.boardId, sibling.columns.not_started, "De otro tablero");
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let locked!: () => void;
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const holder = db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT 1 FROM tasks WHERE id IN (${foreign.id}, ${otherBoard.id}) FOR UPDATE`,
    );
    locked();
    await held;
  });
  await ready;
  try {
    for (const parentId of [foreign.id, otherBoard.id]) {
      const outcome = await Promise.race([
        createTask(db, { actor: actor(), boardId: mine.boardId, parentId, title: "Hija" }).catch(
          (e: unknown) => e,
        ),
        Bun.sleep(1500).then(() => "esperó"),
      ]);
      expect(outcome).toBeInstanceOf(NotFound);
    }
  } finally {
    release();
    await holder;
  }
});

test("race.property-random-interleaving: operaciones al azar en paralelo mantienen las invariantes", async () => {
  // Generador determinista: el mismo reparto en cada ejecución.
  // LCG de 32 bits con aritmética exacta (Math.imul); se usan los bits altos.
  let seed = 20261222;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const a = await newBoard();
  const b = await newBoard();
  const columnsOf = (board: typeof a) => Object.values(board.columns);
  const ids: string[] = [];
  for (let i = 0; i < 8; i++) ids.push((await task(a.boardId, a.columns.not_started, `T${i}`)).id);

  for (let round = 0; round < 4; round++) {
    // Cada ronda parte de dónde está cada tarea: casi siempre se mueve en su tablero o se
    // transfiere al otro; a veces apunta a una columna del otro tablero (debe dar NotFound).
    const where = new Map(
      (
        await db
          .select({ id: tasks.id, boardId: tasks.boardId })
          .from(tasks)
          .where(inArray(tasks.id, ids))
      ).map((row) => [row.id, row.boardId === a.boardId ? a : b]),
    );
    const ops = Array.from({ length: 12 }, () => {
      const taskId = ids[random(ids.length)]!;
      const home = where.get(taskId)!;
      const other = home === a ? b : a;
      if (random(4) === 0) {
        return () => transferTask(db, { actor: actor(), taskId, boardId: other.boardId });
      }
      const board = random(6) === 0 ? other : home;
      const columnId = columnsOf(board)[random(4)]!;
      const after = random(3) === 0 ? null : random(3) === 0 ? ids[random(ids.length)] : undefined;
      return () =>
        moveTask(db, {
          actor: actor(),
          taskId,
          columnId,
          ...(after === undefined ? {} : { afterTaskId: after }),
        });
    });
    const results = await Promise.allSettled(ops.map((op) => op()));
    for (const result of results) {
      if (result.status === "rejected") {
        // Solo rechazos de dominio: nunca un interbloqueo ni un error interno.
        const ok =
          result.reason instanceof Conflict ||
          result.reason instanceof NotFound ||
          result.reason instanceof Invalid;
        if (!ok) throw result.reason;
      }
    }
  }

  // El reparto cubre lo que dice: tareas transferidas y movimientos en los dos tableros.
  const done = await db
    .select({ type: events.type, boardId: events.boardId })
    .from(events)
    .where(
      and(inArray(events.taskId, ids), inArray(events.type, ["task.moved", "task.transferred"])),
    );
  expect(done.filter((e) => e.type === "task.transferred").length).toBeGreaterThan(2);
  for (const board of [a, b]) {
    expect(
      done.filter((e) => e.type === "task.moved" && e.boardId === board.boardId).length,
    ).toBeGreaterThan(2);
  }

  // Orden total por columna: sin posiciones repetidas.
  for (const board of [a, b]) {
    for (const columnId of columnsOf(board)) {
      const positions = (await cards(columnId)).map((card) => card.position);
      expect(new Set(positions).size).toBe(positions.length);
    }
  }
  // Un evento por cambio: el último evento de cada tarea describe dónde está.
  const rows = await db.select().from(tasks).where(inArray(tasks.id, ids));
  for (const row of rows) {
    const [last] = await db
      .select({ type: events.type, boardId: events.boardId, payload: events.payload })
      .from(events)
      .where(
        and(eq(events.taskId, row.id), inArray(events.type, ["task.moved", "task.transferred"])),
      )
      .orderBy(sql`${events.seq} DESC`)
      .limit(1);
    if (last === undefined) continue;
    const payload = last.payload as { toColumnId?: string; columnId?: string; position: string };
    expect(row.boardId).toBe(last.boardId!);
    expect(row.columnId).toBe(payload.toColumnId ?? payload.columnId!);
    expect(row.position).toBe(payload.position);
  }
});
