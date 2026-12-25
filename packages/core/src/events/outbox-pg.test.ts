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
import { createJobs, EVENT_PROCESS, type Jobs, QueueUnavailable } from "../jobs/queue";
import { createLogger } from "../log";
import { schema } from "../db/client";
import { session, user } from "../db/schema/auth";
import { eventOutbox } from "../db/schema/events";
import { apiTokens } from "../db/schema/tokens";
import { emit } from "./emit";
import { listen, type ListenChannel } from "./listen";
import {
  DeliveryStopped,
  type DrainOptions,
  drainOutbox,
  OUTBOX_MAX_ATTEMPTS,
  releaseQuarantined,
  type StoredEvent,
} from "./outbox";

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
const noFailed: DrainOptions["onFailed"] = (_event, error) => {
  throw error;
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
      onFailed: noFailed,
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
          throw new DeliveryStopped("el worker se reinicia antes del commit");
        },
        { onInvalid: noInvalid, onFailed: noFailed, enqueue },
      ),
    ).rejects.toThrow("se reinicia");
    expect(await pending()).toEqual([id!]);
    await drainOutbox(db, async (event) => void sent.push(event.id), {
      onInvalid: noInvalid,
      onFailed: noFailed,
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
        { onInvalid: noInvalid, onFailed: noFailed, enqueue },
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
      { onInvalid: noInvalid, onFailed: noFailed, enqueue },
    );
    await firstStarted;
    // La primera pasada tiene bloqueadas sus filas: la segunda las salta.
    const second = await drainOutbox(db, async (event) => void delivered.push(event.id), {
      onInvalid: noInvalid,
      onFailed: noFailed,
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
      onFailed: noFailed,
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
      onFailed: noFailed,
      enqueue,
    });
    commit();
    await late;
    await drainOutbox(db, async (event) => void seen.push(event.id), {
      onInvalid: noInvalid,
      onFailed: noFailed,
      enqueue,
    });
    expect(seen).toEqual([...early, late_]);
    expect(await enqueued([...early, late_])).toEqual([1, 1, 1, 1]);
    // Otra pasada (barrido de 30 s) no encola nada más.
    await drainOutbox(db, async () => undefined, {
      onInvalid: noInvalid,
      onFailed: noFailed,
      enqueue,
    });
    expect(await enqueued([...early, late_])).toEqual([1, 1, 1, 1]);
  });

  test("si la pasada falla tras enviar, no queda job; la siguiente deja exactamente uno", async () => {
    const [id] = await emitDeleted(1);
    await expect(
      drainOutbox(
        db,
        async () => {
          throw new DeliveryStopped("el worker se reinicia antes del commit");
        },
        { onInvalid: noInvalid, onFailed: noFailed, enqueue },
      ),
    ).rejects.toThrow("se reinicia");
    expect(await enqueued([id!])).toEqual([0]);
    await drainOutbox(db, async () => undefined, {
      onInvalid: noInvalid,
      onFailed: noFailed,
      enqueue,
    });
    expect(await enqueued([id!])).toEqual([1]);
  });

  test("si falla el borrado tras encolar, el job se deshace con la transacción", async () => {
    const ids = await emitDeleted(2);
    let calls = 0;
    await expect(
      drainOutbox(db, async () => undefined, {
        onInvalid: noInvalid,
        onFailed: noFailed,
        enqueue: async (tx, event) => {
          await enqueue(tx, event);
          // El primero ya está encolado en esta transacción; el segundo falla antes del borrado.
          if (++calls === 2) throw new DeliveryStopped("se cae la conexión");
        },
      }),
    ).rejects.toThrow("se cae");
    expect(await enqueued(ids)).toEqual([0, 0]);
    expect((await pending()).sort()).toEqual([...ids].sort());
    await drainOutbox(db, async () => undefined, {
      onInvalid: noInvalid,
      onFailed: noFailed,
      enqueue,
    });
    expect(await enqueued(ids)).toEqual([1, 1]);
  });

  test("dos pasadas a la vez encolan cada evento una sola vez", async () => {
    const ids = await emitDeleted(20);
    await Promise.all(
      [1, 2, 3].map(() =>
        drainOutbox(db, async () => Bun.sleep(1), {
          batch: 3,
          onInvalid: noInvalid,
          onFailed: noFailed,
          enqueue,
        }),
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
    await drainOutbox(db, async () => undefined, {
      onInvalid: () => undefined,
      onFailed: noFailed,
      enqueue,
    });
    expect(await enqueued([bad])).toEqual([0]);
  });
});

test("ops.delivery-stall-detected: una pasada larga dice que avanza con cada lote confirmado", async () => {
  await emitDeleted(3);
  const left: number[] = [];
  const reads: Promise<unknown>[] = [];
  await drainOutbox(db, async () => undefined, {
    batch: 1,
    onInvalid: noInvalid,
    onFailed: () => undefined,
    enqueue,
    onBatch: () => void reads.push(pending().then((ids) => left.push(ids.length))),
  });
  await Promise.all(reads);
  // Un aviso por lote (el último, vacío), cuando lo suyo ya está confirmado.
  expect(left).toHaveLength(4);
  expect(Math.max(...left)).toBeLessThan(3);
});

describe("outbox.poison-event-quarantined", () => {
  const failures: { id: string; attempts: number; quarantined: boolean }[] = [];
  const options: DrainOptions = {
    onInvalid: noInvalid,
    onFailed: (event, _error, { attempts, quarantined }) =>
      void failures.push({ id: event.id, attempts, quarantined }),
    enqueue,
  };
  beforeEach(() => void failures.splice(0));
  /** Como si ya hubiera pasado la espera hasta el siguiente intento. */
  const waitOver = () =>
    db.execute(sql`UPDATE event_outbox SET retry_at = now() WHERE retry_at <> 'infinity'`);

  test("uno que falla no retiene a los demás, ni los entrega o encola dos veces", async () => {
    const [before, bad, after] = (await emitDeleted(3)) as [string, string, string];
    const seen: string[] = [];
    const deliver = async (event: StoredEvent) => {
      if (event.id === bad) throw new Error("no se puede entregar");
      seen.push(event.id);
    };
    await drainOutbox(db, deliver, options);
    expect(seen).toEqual([before, after]);
    expect(await enqueued([before, bad, after])).toEqual([1, 0, 1]);
    expect(await pending()).toEqual([bad]);
    // Hasta que pase su espera, otra pasada ni lo intenta.
    await drainOutbox(db, deliver, options);
    expect(failures).toEqual([{ id: bad, attempts: 1, quarantined: false }]);
    // Si era pasajero, el siguiente intento lo entrega y lo encola.
    await waitOver();
    await drainOutbox(db, async (event) => void seen.push(event.id), options);
    expect(seen).toEqual([before, after, bad]);
    expect(await enqueued([bad])).toEqual([1]);
    expect(await pending()).toEqual([]);
  });

  test("un fallo de la base al encolar uno no deshace los demás", async () => {
    const ids = await emitDeleted(3);
    await drainOutbox(db, async () => undefined, {
      ...options,
      enqueue: async (tx, event) => {
        await enqueue(tx, event);
        if (event.id === ids[1]) await tx.execute(sql`SELECT 1 / 0`);
      },
    });
    expect(await enqueued(ids)).toEqual([1, 0, 1]);
    expect(await pending()).toEqual([ids[1]!]);
  });

  test("tras varios intentos, cada vez más separados, se aparta; al arrancar se vuelve a probar", async () => {
    const [bad] = (await emitDeleted(1)) as [string];
    let calls = 0;
    const deliver = async () => {
      calls += 1;
      throw new Error("no se puede entregar");
    };
    const waits: number[] = [];
    for (let i = 0; i < OUTBOX_MAX_ATTEMPTS + 3; i += 1) {
      await drainOutbox(db, deliver, options);
      const { rows } = await db.execute<{ wait: number | null }>(
        sql`SELECT CASE WHEN retry_at < 'infinity' THEN extract(epoch FROM retry_at - now())::float8 END AS wait
            FROM event_outbox WHERE event_id = ${bad}`,
      );
      if (rows[0]!.wait !== null) waits.push(rows[0]!.wait);
      await waitOver();
    }
    expect(calls).toBe(OUTBOX_MAX_ATTEMPTS);
    expect(failures.filter((f) => f.quarantined)).toEqual([
      { id: bad, attempts: OUTBOX_MAX_ATTEMPTS, quarantined: true },
    ]);
    expect(waits).toHaveLength(OUTBOX_MAX_ATTEMPTS - 1);
    expect(waits.every((wait, i) => i === 0 || wait >= waits[i - 1]!)).toBe(true);
    // Un corte pasajero de unos minutos no aparta nada.
    expect(waits.reduce((sum, wait) => sum + wait, 0)).toBeGreaterThan(5 * 60);
    expect(await pending()).toEqual([bad]);

    expect(await releaseQuarantined(db)).toBe(1);
    const seen: string[] = [];
    await drainOutbox(db, async (event) => void seen.push(event.id), options);
    expect(seen).toEqual([bad]);
    expect(await enqueued([bad])).toEqual([1]);
    expect(await pending()).toEqual([]);
  });

  test("parar el worker no cuenta como un fallo del evento", async () => {
    const [id] = (await emitDeleted(1)) as [string];
    const stopping = async () => {
      throw new DeliveryStopped("worker parado");
    };
    await expect(drainOutbox(db, stopping, options)).rejects.toThrow("worker parado");
    expect(failures).toEqual([]);
    expect(await db.select().from(eventOutbox)).toMatchObject([
      { eventId: id, attempts: 0, retryAt: null },
    ]);
  });
});

describe("outbox.shared-failure-not-quarantined", () => {
  const failures: string[] = [];
  const options: DrainOptions = {
    onInvalid: noInvalid,
    onFailed: (event) => void failures.push(event.id),
    enqueue,
  };
  beforeEach(() => void failures.splice(0));
  /** La base rechaza los jobs que cumplan `condition` mientras dura `run`; con «discard», sin error. */
  const rejecting = async (
    condition: string,
    run: () => Promise<void>,
    how: "error" | "discard" = "error",
  ) => {
    const body = how === "error" ? "RAISE insufficient_privilege" : "RETURN NULL";
    await db.execute(sql`CREATE FUNCTION no_jobs() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN ${sql.raw(body)}; END $$`);
    await db.execute(sql`CREATE TRIGGER no_jobs BEFORE INSERT ON pgboss.job
      FOR EACH ROW WHEN (${sql.raw(condition)}) EXECUTE FUNCTION no_jobs()`);
    try {
      await run();
    } finally {
      await db.execute(sql`DROP FUNCTION no_jobs() CASCADE`);
    }
  };
  const drain = () => drainOutbox(db, async () => undefined, options);

  test.each(["error", "discard"] as const)(
    "si la cola no admite nada (%s), ninguno gasta sus intentos y al volver salen todos",
    async (how) => {
      const ids = await emitDeleted(3);
      await rejecting(
        "true",
        async () => {
          for (let i = 0; i <= OUTBOX_MAX_ATTEMPTS; i += 1) {
            await expect(drain()).rejects.toBeInstanceOf(QueueUnavailable);
          }
        },
        how,
      );
      expect(failures).toEqual([]);
      expect(await db.select().from(eventOutbox)).toMatchObject(
        ids.map(() => ({ attempts: 0, retryAt: null })),
      );
      // Sin reiniciar el worker, y una vez cada uno.
      await drain();
      expect(await enqueued(ids)).toEqual([1, 1, 1]);
      expect(await pending()).toEqual([]);
    },
  );

  test("si la cola funciona y solo rechaza un evento, la culpa es suya", async () => {
    const [before, bad, after] = (await emitDeleted(3)) as [string, string, string];
    await rejecting(`NEW.data->>'eventId' = '${bad}'`, async () => void (await drain()));
    expect(failures).toEqual([bad]);
    expect(await enqueued([before, bad, after])).toEqual([1, 0, 1]);
    expect(await pending()).toEqual([bad]);
    // La prueba de la cola no deja nada.
    const { rows } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM pgboss.job j
      WHERE name = ${EVENT_PROCESS} AND NOT EXISTS (SELECT 1 FROM events e WHERE e.id::text = j.data->>'eventId')`);
    expect(rows[0]!.n).toBe(0);
  });
});

describe("si pg-boss no crea el job", () => {
  test("la fila del evento sin job sigue en el outbox, y no gasta intentos", async () => {
    // Otra base: una cola `event.process` ya creada con política `short` (un solo job pendiente),
    // que `createQueue` respeta; el segundo `send` devuelve null, y el de cualquier otro evento también.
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
      const problems: string[] = [];
      const pass = drainOutbox(other, async () => undefined, {
        onInvalid: noInvalid,
        onFailed: (_event, error) => void problems.push(String(error)),
        enqueue: (tx, event) => shortJobs.enqueueEvent(tx, event),
      });
      await expect(pass).rejects.toBeInstanceOf(QueueUnavailable);
      expect(problems).toEqual([]);
      expect(await other.select().from(eventOutbox)).toMatchObject([
        { attempts: 0 },
        { attempts: 0 },
      ]);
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
