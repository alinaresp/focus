// race.trash-and-restore-concurrently (Postgres real): enviar a la papelera y restaurar a la vez,
// sobre la tarea y sus subtareas, deja un estado coherente con sus eventos.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, asc, inArray, sql } from "drizzle-orm";
import { session } from "../../../test/invitations";
import { createPgTestDb, waitForBackend } from "../../../test/pg";
import { pgWorkspace } from "../../../test/pg-workspace";
import { addBoard, addTask } from "../../../test/work";
import { events } from "../../db/schema/events";
import { tasks } from "../../db/schema/work";
import { Conflict } from "../../errors";
import { restoreTask } from "./restore";
import { trashTask } from "./trash";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let ws: Awaited<ReturnType<typeof pgWorkspace>>;
beforeAll(async () => {
  db = await createPgTestDb({ max: 10 });
  ws = await pgWorkspace(db, "PAP");
});
afterAll(async () => {
  await db.close();
});

const actor = () => session(ws.ownerId);

async function family() {
  const { boardId, columns: c } = await addBoard(db, {
    workspaceId: ws.workspaceId,
    projectId: ws.projectId,
  });
  const base = { workspaceId: ws.workspaceId, boardId, columnId: c.active };
  const parent = await addTask(db, { ...base, title: "Padre" });
  const subs = [];
  for (const title of ["Una", "Dos", "Tres"]) {
    subs.push(await addTask(db, { ...base, parentId: parent.id, title }));
  }
  return { parent: parent.id, subs: subs.map((s) => s.id) };
}

async function slowTaskUpdates<T>(run: () => Promise<T>): Promise<T> {
  await db.execute(sql`CREATE FUNCTION test_slow_trash() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.3); RETURN NEW; END $$`);
  await db.execute(sql`CREATE TRIGGER test_slow_trash BEFORE UPDATE ON tasks
    FOR EACH ROW EXECUTE FUNCTION test_slow_trash()`);
  try {
    return await run();
  } finally {
    await db.execute(sql`DROP TRIGGER test_slow_trash ON tasks`);
    await db.execute(sql`DROP FUNCTION test_slow_trash()`);
  }
}

/**
 * Ninguna subtarea viva bajo un padre en la papelera, y el estado es el que resulta de reproducir
 * los eventos de la familia en orden: enviar el padre se lleva las subtareas vivas (un mismo
 * envío), restaurarlo devuelve las de su envío; las de una subtarea, solo a ella.
 */
async function expectCoherent(f: { parent: string; subs: string[] }) {
  const ids = [f.parent, ...f.subs];
  const rows = await db
    .select({ id: tasks.id, deletedAt: tasks.deletedAt })
    .from(tasks)
    .where(inArray(tasks.id, ids));
  const real = new Map(rows.map((r) => [r.id, r.deletedAt]));
  if (real.get(f.parent) !== null) {
    for (const id of f.subs) expect(real.get(id)).not.toBeNull();
  }
  const log = await db
    .select({ seq: events.seq, type: events.type, taskId: events.taskId })
    .from(events)
    .where(
      and(inArray(events.taskId, ids), inArray(events.type, ["task.trashed", "task.restored"])),
    )
    .orderBy(asc(events.seq));
  // Envío al que pertenece cada tarea en la papelera, o null si está viva.
  const model = new Map<string, string | null>(ids.map((id) => [id, null]));
  for (const event of log) {
    const batch = String(event.seq);
    if (event.taskId === f.parent) {
      const own = model.get(f.parent)!;
      if (event.type === "task.trashed") {
        expect(own).toBeNull();
        for (const id of ids) if (model.get(id) === null) model.set(id, batch);
      } else {
        expect(own).not.toBeNull();
        for (const id of ids) if (model.get(id) === own) model.set(id, null);
      }
    } else {
      expect(model.get(event.taskId!) === null).toBe(event.type === "task.trashed");
      model.set(event.taskId!, event.type === "task.trashed" ? batch : null);
    }
  }
  for (const id of ids) expect(real.get(id) === null).toBe(model.get(id) === null);
  // Las de un mismo envío comparten instante; las de envíos distintos, no se confunden.
  const byBatch = new Map<string, Set<string | null>>();
  for (const id of ids) {
    const batch = model.get(id);
    if (batch === null || batch === undefined) continue;
    byBatch.set(batch, (byBatch.get(batch) ?? new Set()).add(real.get(id)!));
  }
  for (const instants of byBatch.values()) expect(instants.size).toBe(1);
}

test("race.trash-and-restore-concurrently: enviar primero; restaurar espera y la devuelve", async () => {
  const f = await family();
  const results = await slowTaskUpdates(async () => {
    const trashing = trashTask(db, { actor: actor(), taskId: f.parent });
    await waitForBackend(db, "PgSleep");
    const restoring = restoreTask(db, { actor: actor(), taskId: f.parent });
    return Promise.allSettled([trashing, restoring]);
  });
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
  const rows = await db
    .select()
    .from(tasks)
    .where(inArray(tasks.id, [f.parent, ...f.subs]));
  for (const row of rows) expect(row.deletedAt).toBeNull();
  await expectCoherent(f);
});

test("race.trash-and-restore-concurrently: restaurar primero; enviar espera y se la lleva", async () => {
  const f = await family();
  await trashTask(db, { actor: actor(), taskId: f.parent });
  const results = await slowTaskUpdates(async () => {
    const restoring = restoreTask(db, { actor: actor(), taskId: f.parent });
    await waitForBackend(db, "PgSleep");
    const trashing = trashTask(db, { actor: actor(), taskId: f.parent });
    return Promise.allSettled([restoring, trashing]);
  });
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
  const rows = await db
    .select()
    .from(tasks)
    .where(inArray(tasks.id, [f.parent, ...f.subs]));
  for (const row of rows) expect(row.deletedAt).not.toBeNull();
  expect(new Set(rows.map((r) => r.deletedAt)).size).toBe(1);
  await expectCoherent(f);
});

test("race.trash-and-restore-concurrently: padre y subtareas al azar en paralelo", async () => {
  let seed = 20261222;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const f = await family();
  const all = [f.parent, ...f.subs];
  for (let round = 0; round < 6; round++) {
    const ops = Array.from({ length: 8 }, () => {
      const taskId = all[random(all.length)]!;
      const run = random(2) === 0 ? trashTask : restoreTask;
      return () => run(db, { actor: actor(), taskId });
    });
    const results = await Promise.allSettled(ops.map((op) => op()));
    for (const result of results) {
      // Solo «su padre sigue en la papelera»: nunca un interbloqueo ni un error interno.
      if (result.status === "rejected" && !(result.reason instanceof Conflict)) throw result.reason;
    }
    await expectCoherent(f);
  }
});
