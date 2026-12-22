// Consumidor del outbox y conexión LISTEN contra Postgres real (TRD §7 y §8, D29): orden de `seq`,
// reentrega si la entrega falla antes del commit (events.missed-notify-recovered, parte del
// socket), dos pasadas a la vez sin entregar dos veces, y los avisos `foco_events` y
// `foco_credentials` (este, del trigger de la migración 0008), también tras perder la conexión.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createPgTestDb } from "../../test/pg";
import { session, user } from "../db/schema/auth";
import { eventOutbox } from "../db/schema/events";
import { emit } from "./emit";
import { listen, type ListenChannel } from "./listen";
import { drainOutbox, type StoredEvent } from "./outbox";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
beforeAll(async () => {
  db = await createPgTestDb();
});
afterAll(async () => {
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
const pending = async () =>
  (await db.select({ id: eventOutbox.eventId }).from(eventOutbox)).map((row) => row.id);

describe("drainOutbox", () => {
  test("entrega en orden de seq, valida y vacía el outbox", async () => {
    const ids = await emitDeleted(3);
    const seen: StoredEvent[] = [];
    const taken = await drainOutbox(db, async (event) => void seen.push(event), {
      batch: 2,
      onInvalid: noInvalid,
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
        { onInvalid: noInvalid },
      ),
    ).rejects.toThrow("se reinicia");
    expect(await pending()).toEqual([id!]);
    await drainOutbox(db, async (event) => void sent.push(event.id), { onInvalid: noInvalid });
    // Por el socket llega dos veces con el mismo id: el cliente descarta la repetición (D23).
    expect(sent).toEqual([id!, id!]);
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
      { onInvalid: noInvalid },
    );
    await firstStarted;
    // La primera pasada tiene bloqueadas sus filas: la segunda las salta.
    const second = await drainOutbox(db, async (event) => void delivered.push(event.id), {
      onInvalid: noInvalid,
    });
    expect(second).toBe(0);
    release();
    expect(await first).toBe(4);
    expect(delivered).toEqual(ids);
  });

  test("un evento que no valida se avisa, no se entrega y no atasca la cola", async () => {
    await db.execute(
      sql`INSERT INTO events (type, actor_client, payload) VALUES ('pomodoro.desconocido', 'system', '{}')`,
    );
    const [valid] = await emitDeleted(1);
    const invalid: string[] = [];
    const seen: string[] = [];
    await drainOutbox(db, async (event) => void seen.push(event.id), {
      onInvalid: (id) => invalid.push(id),
    });
    expect(invalid).toHaveLength(1);
    expect(seen).toEqual([valid!]);
    expect(await pending()).toEqual([]);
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
