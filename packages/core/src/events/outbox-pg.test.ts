// Consumidor del outbox y conexión LISTEN contra Postgres real y pg-boss real (TRD §7 y §8, D29):
// orden de `seq`, reentrega si la entrega falla antes del commit y un job `event.process` por
// evento, ni más ni menos (events.missed-notify-recovered), dos pasadas a la vez sin entregar ni
// encolar dos veces, y los avisos `foco_events` y `foco_credentials` (este, del trigger de la
// migración 0008), también tras perder la conexión.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { createPgTestDb } from "../../test/pg";
import { PgBoss } from "pg-boss";
import { createJobs, EVENT_PROCESS, type Jobs } from "../jobs/queue";
import { createLogger } from "../log";
import { schema } from "../db/client";
import { session, user } from "../db/schema/auth";
import { eventOutbox } from "../db/schema/events";
import { apiTokens } from "../db/schema/tokens";
import { emit } from "./emit";
import { listen, type ListenChannel } from "./listen";
import { drainOutbox, type StoredEvent } from "./outbox";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let jobs: Jobs;
beforeAll(async () => {
  db = await createPgTestDb();
  jobs = createJobs(db.url, { log: createLogger({ service: "worker", level: "silent" }) });
  await jobs.start();
});
afterAll(async () => {
  await jobs.stop();
  await db.close();
});
beforeEach(async () => {
  await db.delete(eventOutbox);
});

/** Eventos sin workspace (no necesitan fixtures): `workspace.deleted` de un workspace inventado. */
async function emitDeleted(count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const { id } = await db.transaction((tx) =>
      emit(tx, {
        type: "workspace.deleted",
        workspaceId: null,
        actor: { userId: crypto.randomUUID(), client: "web" },
        payload: { workspaceId: crypto.randomUUID(), key: "DEL", memberIds: [] },
      }),
    );
    ids.push(id);
  }
  return ids;
}

const noInvalid = () => {
  throw new Error("ningún evento debería ser inválido");
};
const enqueue: Jobs["enqueueEvent"] = (tx, event) => jobs.enqueueEvent(tx, event);
/** Jobs `event.process` de cada evento, en cualquier estado. */
async function enqueued(ids: readonly string[]): Promise<number[]> {
  const counts: number[] = [];
  for (const id of ids) {
    const result = (await db.execute(
      sql`SELECT count(*)::int AS n FROM pgboss.job
          WHERE name = ${EVENT_PROCESS} AND data->>'eventId' = ${id}`,
    )) as unknown as { rows: { n: number }[] };
    counts.push(result.rows[0]!.n);
  }
  return counts;
}
const pending = async () =>
  (await db.select({ id: eventOutbox.eventId }).from(eventOutbox)).map((row) => row.id);

describe("drainOutbox", () => {
  test("entrega en orden de seq, valida y vacía el outbox", async () => {
    const ids = await emitDeleted(3);
    const seen: StoredEvent[] = [];
    const taken = await drainOutbox(db, async (event) => void seen.push(event), {
      batch: 2,
      onInvalid: noInvalid,
      enqueue,
    });
    expect(taken).toBe(3);
    expect(seen.map((event) => event.id)).toEqual(ids);
    expect(seen.map((event) => event.seq)).toEqual(
      [...seen.map((e) => e.seq)].sort((a, b) => a - b),
    );
    expect(seen[0]?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
    expect(await pending()).toEqual([]);
  });

  test("si la entrega falla tras enviar, la fila sigue y la siguiente pasada lo reentrega", async () => {
    const [id] = await emitDeleted(1);
    const sent: string[] = [];
    await expect(
      drainOutbox(
        db,
        async (event) => {
          sent.push(event.id);
          throw new Error("el worker se reinicia antes del commit");
        },
        { onInvalid: noInvalid, enqueue },
      ),
    ).rejects.toThrow("se reinicia");
    expect(await pending()).toEqual([id!]);
    await drainOutbox(db, async (event) => void sent.push(event.id), {
      onInvalid: noInvalid,
      enqueue,
    });
    // Por el socket llega dos veces con el mismo id: el cliente descarta la repetición (D23).
    expect(sent).toEqual([id!, id!]);
    expect(await pending()).toEqual([]);
  });

  test("una pasada puede durar más que el límite de las transacciones de `core`", async () => {
    const [id] = await emitDeleted(1);
    const pool = new Pool({
      connectionString: db.url,
      max: 1,
      options: "-c transaction_timeout=200ms",
    });
    const limited = drizzle({ client: pool, schema, casing: "snake_case" });
    const seen: string[] = [];
    try {
      await drainOutbox(
        limited,
        async (event) => {
          await Bun.sleep(500);
          seen.push(event.id);
        },
        { onInvalid: noInvalid, enqueue },
      );
    } finally {
      await pool.end();
    }
    expect(seen).toEqual([id!]);
    expect(await pending()).toEqual([]);
  });

  test("dos pasadas a la vez no entregan el mismo evento dos veces", async () => {
    const ids = await emitDeleted(4);
    const delivered: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let started!: () => void;
    const firstStarted = new Promise<void>((resolve) => (started = resolve));
    const first = drainOutbox(
      db,
      async (event) => {
        started();
        await held;
        delivered.push(event.id);
      },
      { onInvalid: noInvalid, enqueue },
    );
    await firstStarted;
    // La primera pasada tiene bloqueadas sus filas: la segunda las salta.
    const second = await drainOutbox(db, async (event) => void delivered.push(event.id), {
      onInvalid: noInvalid,
      enqueue,
    });
    expect(second).toBe(0);
    release();
    expect(await first).toBe(4);
    expect(delivered).toEqual(ids);
  });

  test("un evento que no valida se avisa, no se entrega y no atasca la cola", async () => {
    await db.execute(
      sql`INSERT INTO events (type, actor_id, actor_client, payload) VALUES ('pomodoro.desconocido', uuidv7(), 'system', '{}')`,
    );
    const [valid] = await emitDeleted(1);
    const invalid: string[] = [];
    const seen: string[] = [];
    await drainOutbox(db, async (event) => void seen.push(event.id), {
      onInvalid: (id) => invalid.push(id),
      enqueue,
    });
    expect(invalid).toHaveLength(1);
    expect(seen).toEqual([valid!]);
    expect(await pending()).toEqual([]);
  });
});

describe("events.missed-notify-recovered: un job event.process por evento", () => {
  test("eventos pendientes, uno confirmado tarde y muy atrás en seq: uno cada uno", async () => {
    // El tardío toma su seq antes que los demás y confirma después de la primera pasada.
    let commit!: () => void;
    const held = new Promise<void>((resolve) => (commit = resolve));
    let emitted!: (id: string) => void;
    const lateId = new Promise<string>((resolve) => (emitted = resolve));
    const late = db.transaction(async (tx) => {
      const { id } = await emit(tx, {
        type: "workspace.deleted",
        workspaceId: null,
        actor: { userId: crypto.randomUUID(), client: "web" },
        payload: { workspaceId: crypto.randomUUID(), key: "TAR", memberIds: [] },
      });
      emitted(id);
      await held;
    });
    const late_ = await lateId;
    const early = await emitDeleted(3);
    const seen: string[] = [];
    await drainOutbox(db, async (event) => void seen.push(event.id), {
      onInvalid: noInvalid,
      enqueue,
    });
    commit();
    await late;
    await drainOutbox(db, async (event) => void seen.push(event.id), {
      onInvalid: noInvalid,
      enqueue,
    });
    expect(seen).toEqual([...early, late_]);
    expect(await enqueued([...early, late_])).toEqual([1, 1, 1, 1]);
    // Otra pasada (barrido de 30 s) no encola nada más.
    await drainOutbox(db, async () => undefined, { onInvalid: noInvalid, enqueue });
    expect(await enqueued([...early, late_])).toEqual([1, 1, 1, 1]);
  });

  test("si la pasada falla tras enviar, no queda job; la siguiente deja exactamente uno", async () => {
    const [id] = await emitDeleted(1);
    await expect(
      drainOutbox(
        db,
        async () => {
          throw new Error("el worker se reinicia antes del commit");
        },
        { onInvalid: noInvalid, enqueue },
      ),
    ).rejects.toThrow("se reinicia");
    expect(await enqueued([id!])).toEqual([0]);
    await drainOutbox(db, async () => undefined, { onInvalid: noInvalid, enqueue });
    expect(await enqueued([id!])).toEqual([1]);
  });

  test("si falla el borrado tras encolar, el job se deshace con la transacción", async () => {
    const ids = await emitDeleted(2);
    let calls = 0;
    await expect(
      drainOutbox(db, async () => undefined, {
        onInvalid: noInvalid,
        enqueue: async (tx, event) => {
          await enqueue(tx, event);
          // El primero ya está encolado en esta transacción; el segundo falla antes del borrado.
          if (++calls === 2) throw new Error("se cae la conexión");
        },
      }),
    ).rejects.toThrow("se cae");
    expect(await enqueued(ids)).toEqual([0, 0]);
    expect((await pending()).sort()).toEqual([...ids].sort());
    await drainOutbox(db, async () => undefined, { onInvalid: noInvalid, enqueue });
    expect(await enqueued(ids)).toEqual([1, 1]);
  });

  test("dos pasadas a la vez encolan cada evento una sola vez", async () => {
    const ids = await emitDeleted(20);
    await Promise.all(
      [1, 2, 3].map(() =>
        drainOutbox(db, async () => Bun.sleep(1), { batch: 3, onInvalid: noInvalid, enqueue }),
      ),
    );
    expect(await enqueued(ids)).toEqual(ids.map(() => 1));
    expect(await pending()).toEqual([]);
  });

  test("un evento que no valida no se encola", async () => {
    const result = (await db.execute(
      sql`INSERT INTO events (type, actor_id, actor_client, payload) VALUES ('pomodoro.desconocido', uuidv7(), 'system', '{}')
          RETURNING id`,
    )) as unknown as { rows: { id: string }[] };
    const bad = result.rows[0]!.id;
    await drainOutbox(db, async () => undefined, { onInvalid: () => undefined, enqueue });
    expect(await enqueued([bad])).toEqual([0]);
  });
});

describe("si pg-boss no crea el job", () => {
  test("la pasada falla y la fila sigue en el outbox", async () => {
    // Otra base: una cola `event.process` ya creada con política `short` (un solo job pendiente),
    // que `createQueue` respeta; el segundo `send` devuelve null.
    const other = await createPgTestDb();
    const preset = new PgBoss({ connectionString: other.url, max: 1 });
    await preset.start();
    await preset.createQueue(EVENT_PROCESS, { policy: "short" });
    await preset.stop({ graceful: true });
    const shortJobs = createJobs(other.url, {
      log: createLogger({ service: "worker", level: "silent" }),
    });
    await shortJobs.start();
    try {
      for (let i = 0; i < 2; i++) {
        await other.transaction((tx) =>
          emit(tx, {
            type: "workspace.deleted",
            workspaceId: null,
            actor: { userId: crypto.randomUUID(), client: "web" },
            payload: { workspaceId: crypto.randomUUID(), key: "COR", memberIds: [] },
          }),
        );
      }
      await expect(
        drainOutbox(other, async () => undefined, {
          onInvalid: noInvalid,
          enqueue: (tx, event) => shortJobs.enqueueEvent(tx, event),
        }),
      ).rejects.toThrow("no se encoló");
      expect(await other.select().from(eventOutbox)).toHaveLength(2);
    } finally {
      await shortJobs.stop();
      await other.close();
    }
  });
});

describe("listen", () => {
  test("avisa de eventos y de sesiones borradas, también tras perder la conexión", async () => {
    const notes: [ListenChannel, string][] = [];
    let connected = 0;
    let errors = 0;
    let onConnect: (() => void) | null = null;
    const listener = listen(
      db.url,
      {
        onConnected: () => {
          connected++;
          onConnect?.();
        },
        onNotification: (channel, payload) => notes.push([channel, payload]),
        onError: () => void errors++,
      },
      { firstDelayMs: 20 },
    );
    const until = async (check: () => boolean) => {
      for (let i = 0; i < 300 && !check(); i++) await Bun.sleep(10);
      expect(check()).toBe(true);
    };
    try {
      await until(() => connected === 1);

      await emitDeleted(1);
      await until(() => notes.some(([channel]) => channel === "foco_events"));

      const [account] = await db
        .insert(user)
        .values({ name: "Ola", email: "ola@foco.test", handle: "ola", emailVerified: true })
        .returning({ id: user.id });
      const [row] = await db
        .insert(session)
        .values({
          userId: account!.id,
          token: crypto.randomUUID(),
          expiresAt: sql`now() + interval '1 day'` as unknown as Date,
        })
        .returning({ id: session.id });
      await db.delete(session);
      await until(() => notes.some((n) => n[0] === "foco_credentials" && n[1] === row!.id));

      // Un token, al revocarlo (F2-T06); usarlo no avisa.
      const [issued] = await db
        .insert(apiTokens)
        .values({
          userId: account!.id,
          name: "CLI",
          tokenHash: "0".repeat(64),
          prefix: "foco_pat_0000",
          scopes: ["read"],
        })
        .returning({ id: apiTokens.id });
      const about = () => notes.filter((n) => n[0] === "foco_credentials" && n[1] === issued!.id);
      await db.update(apiTokens).set({ lastUsedAt: sql`now()` });
      // Los avisos llegan en orden: si este ya está aquí, el uso no mandó ninguno.
      await emitDeleted(1);
      await until(() => notes.filter(([channel]) => channel === "foco_events").length > 1);
      expect(about()).toEqual([]);
      await db.update(apiTokens).set({ revokedAt: sql`now()` });
      await until(() => about().length > 0);
      expect(about()).toHaveLength(1);

      // Postgres corta la conexión LISTEN: avisa del error, reconecta y vuelve a escuchar.
      const reconnected = new Promise<void>((resolve) => (onConnect = resolve));
      await db.execute(
        sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
            WHERE datname = current_database() AND application_name = 'foco-listen'`,
      );
      await reconnected;
      expect(errors).toBeGreaterThan(0);
      notes.length = 0;
      await emitDeleted(1);
      await until(() => notes.some(([channel]) => channel === "foco_events"));
    } finally {
      await listener.stop();
    }
  });

  test("tras reconectar, ningún aviso llega antes de onConnected", async () => {
    const log: string[] = [];
    let connected = 0;
    const listener = listen(
      db.url,
      {
        onConnected: () => {
          connected++;
          log.push("connected");
        },
        onNotification: (channel) => log.push(channel),
        onError: () => log.push("error"),
      },
      { firstDelayMs: 5 },
    );
    // Eventos sin parar mientras se corta y se recupera la conexión: alguno cae entre el LISTEN y
    // la vuelta de la puesta en marcha.
    let emitting = true;
    const emitter = (async () => {
      while (emitting) await emitDeleted(1);
    })();
    try {
      for (let round = 0; round < 40; round++) {
        const before = connected;
        await db.execute(
          sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
              WHERE datname = current_database() AND application_name = 'foco-listen'`,
        );
        for (let i = 0; i < 300 && connected === before; i++) await Bun.sleep(5);
      }
    } finally {
      emitting = false;
      await emitter;
      await listener.stop();
    }
    // Entre un error y la siguiente conexión, nada.
    let down = false;
    for (const entry of log) {
      if (entry === "error") down = true;
      else if (entry === "connected") down = false;
      else expect(down).toBe(false);
    }
    expect(log.filter((entry) => entry === "connected").length).toBeGreaterThan(1);
  });
});
