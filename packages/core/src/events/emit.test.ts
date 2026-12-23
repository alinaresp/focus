// events.no-notify-on-rollback y events.notify-oversized-payload, con el trigger real de la
// migración sobre PGlite.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { pgFailure, createTestDb, sqlState, SQLSTATE, type TestDb } from "../../test/db";
import { createWorld, type World } from "../../test/fixtures/world";
import type { Tx } from "../db/client";
import { eventOutbox, events } from "../db/schema/events";
import { MissingEventError, NothingChanged, readUseCase, writeUseCase } from "../usecases/define";
import { expectEmits } from "../../test/events";
import { emit, type NewEvent } from "./emit";

let db: TestDb;
let world: World;
let notified: string[] = [];

beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  await db.client.listen("foco_events", (payload) => notified.push(payload));
});
afterAll(() => db.close());
let baseline = { events: 0, outbox: 0 };
beforeEach(async () => {
  // Los eventos no se borran (ni con TRUNCATE): cada caso cuenta desde lo que ya había.
  await settle();
  baseline = await rawCounts();
  notified = [];
});

/** Da tiempo a que lleguen los NOTIFY ya confirmados. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

const deleted = (memberIds: string[] = []): NewEvent<"workspace.deleted"> => ({
  type: "workspace.deleted",
  workspaceId: null,
  actor: { userId: world.people.owner, client: "web" },
  payload: { workspaceId: world.workspaces.otr, key: "OTR", memberIds },
});

/** Un evento cuyo payload serializado mide al menos `bytes`. */
function sized(bytes: number): NewEvent<"workspace.deleted"> {
  const ids = Array.from({ length: Math.ceil(bytes / 39) }, () => world.people.member);
  return deleted(ids);
}

const rawCounts = async () => ({
  events: (await db.select().from(events)).length,
  outbox: (await db.select().from(eventOutbox)).length,
});
/** Eventos y filas del outbox añadidos por el caso en curso. */
const counts = async () => {
  const now = await rawCounts();
  return { events: now.events - baseline.events, outbox: now.outbox - baseline.outbox };
};

describe("events.no-notify-on-rollback", () => {
  const failing = writeUseCase("test.failsAfterEmit", async (ctx) => {
    await ctx.emit(deleted());
    throw new Error("falla después de emitir");
  });

  test("un caso de uso que falla tras insertar el evento no deja evento, outbox ni NOTIFY", async () => {
    await expect(failing(db, undefined)).rejects.toThrow("falla después de emitir");
    await settle();
    expect(await counts()).toEqual({ events: 0, outbox: 0 });
    expect(notified).toEqual([]);
  });

  test("un caso de uso de escritura que no emite se deshace entero", async () => {
    const silent = writeUseCase("test.writesWithoutEvent", async (ctx) => {
      await ctx.tx.execute(sql`UPDATE organization SET name = 'cambiado' WHERE key = 'FOC'`);
    });
    await expect(silent(db, undefined)).rejects.toBeInstanceOf(MissingEventError);
    const [row] = await db
      .execute<{ name: string }>(sql`SELECT name FROM organization WHERE key = 'FOC'`)
      .then((r) => r.rows);
    expect(row?.name).toBe("Foco");
    expect(notified).toEqual([]);
  });

  test("NothingChanged devuelve su resultado y deshace lo escrito antes, sin eventos", async () => {
    const idle = writeUseCase<undefined, { same: boolean }>("test.nothingChanged", async (ctx) => {
      await ctx.tx.execute(sql`UPDATE organization SET name = 'cambiado' WHERE key = 'FOC'`);
      throw new NothingChanged({ same: true });
    });
    expect(await idle(db, undefined)).toEqual({ same: true });
    const [row] = await db
      .execute<{ name: string }>(sql`SELECT name FROM organization WHERE key = 'FOC'`)
      .then((r) => r.rows);
    expect(row?.name).toBe("Foco");
    expect(await counts()).toEqual({ events: 0, outbox: 0 });
    expect(notified).toEqual([]);
  });

  test("un evento emitido en un savepoint deshecho no cuenta", async () => {
    const sneaky = writeUseCase("test.savepointRollback", async (ctx) => {
      await ctx.tx
        .transaction(async (inner) => {
          await emit(inner as unknown as Tx, deleted());
          await ctx.emit(deleted());
          inner.rollback();
        })
        .catch(() => undefined);
      await ctx.tx.execute(sql`UPDATE organization SET name = 'cambiado' WHERE key = 'FOC'`);
    });
    await expect(sneaky(db, undefined)).rejects.toBeInstanceOf(MissingEventError);
    await settle();
    expect(await counts()).toEqual({ events: 0, outbox: 0 });
    expect(notified).toEqual([]);
  });

  test("un caso de uso de lectura llamado dentro de una transacción abierta no escribe", async () => {
    const sneaky = readUseCase("test.readInsideTx", (tx: Tx) =>
      tx.execute(sql`UPDATE organization SET name = 'cambiado' WHERE key = 'FOC'`),
    );
    await expect(
      db.transaction((tx) => sneaky(tx as unknown as TestDb, undefined)),
    ).rejects.toThrow("READ ONLY");
  });

  test("expectEmits pasa con el evento confirmado y falla si el tipo no coincide", async () => {
    const ok = writeUseCase("test.emitsDeleted", async (ctx) => ctx.emit(deleted()));
    await expectEmits(db, ok, undefined, ["workspace.deleted"]);
    await expect(expectEmits(db, ok, undefined, [])).rejects.toThrow();
  });

  test("un caso de uso de lectura no puede escribir", async () => {
    const sneaky = readUseCase("test.readWrites", (tx: Tx) =>
      tx.execute(sql`UPDATE organization SET name = 'cambiado' WHERE key = 'FOC'`),
    );
    expect(await sqlState(() => sneaky(db, undefined))).toBe("25006");
  });

  test("un caso de uso de lectura ve una sola instantánea (REPEATABLE READ)", async () => {
    const level = readUseCase("test.readSnapshot", async (tx: Tx) => {
      const result = (await tx.execute(
        sql`SELECT current_setting('transaction_isolation') AS level`,
      )) as unknown as { rows: { level: string }[] };
      return result.rows[0]!.level;
    });
    expect(await level(db, undefined)).toBe("repeatable read");
  });

  test("un caso de uso que confirma emite un NOTIFY con su seq, tras el commit", async () => {
    const ok = writeUseCase("test.emits", async (ctx) => {
      const emitted = await ctx.emit(deleted());
      await settle();
      // Dentro de la transacción aún no se ha notificado nada.
      expect(notified).toEqual([]);
      return emitted;
    });
    const emitted = await ok(db, undefined);
    await settle();
    expect(notified).toEqual([String(emitted.seq)]);
    expect(await counts()).toEqual({ events: 1, outbox: 1 });
  });
});

describe("events.notify-oversized-payload", () => {
  for (const bytes of [6_999, 8_000, 64_000]) {
    test(`un evento de ${bytes} bytes se confirma, entra en el outbox y el NOTIFY solo lleva el seq`, async () => {
      // Tamaño exacto del payload tal como lo guarda Postgres: `{"x": "<relleno>"}`.
      const filler = "a".repeat(bytes - '{"x": ""}'.length);
      const [row] = await db
        .insert(events)
        .values({
          workspaceId: world.workspaces.foc,
          type: "test.sized",
          actorId: world.people.owner,
          actorClient: "web",
          payload: { x: filler },
        })
        .returning({ id: events.id, seq: events.seq });
      await settle();
      expect(notified).toEqual([String(row!.seq)]);
      const [size] = await db
        .execute(sql`SELECT octet_length(payload::text) AS n FROM events WHERE id = ${row!.id}`)
        .then((r) => r.rows as { n: number }[]);
      expect(size?.n).toBe(bytes);
      const [outbox] = await db.select().from(eventOutbox).where(eq(eventOutbox.eventId, row!.id));
      expect(outbox).toBeDefined();
    });
  }

  test("un evento grande por emit, con su esquema, también llega solo con el seq", async () => {
    const event = sized(64_000);
    const emitted = await db.transaction((tx) => emit(tx as unknown as Tx, event));
    await settle();
    expect(notified).toEqual([String(emitted.seq)]);
    const [stored] = await db.select().from(events).where(eq(events.id, emitted.id));
    expect(stored?.payload).toEqual(event.payload);
  });
});

describe("tabla events", () => {
  test("un evento no se puede borrar a mano", async () => {
    const emitted = await db.transaction((tx) => emit(tx as unknown as Tx, deleted()));
    expect(await sqlState(() => db.execute(sql`DELETE FROM events WHERE id = ${emitted.id}`))).toBe(
      "23001",
    );
    await db.execute(
      sql`INSERT INTO events (workspace_id, type, actor_id, actor_client, payload) VALUES (${world.workspaces.foc}, 'x.y', ${world.people.owner}, 'web', '{}')`,
    );
    expect(
      await sqlState(() =>
        db.execute(sql`DELETE FROM events WHERE workspace_id = ${world.workspaces.foc}`),
      ),
    ).toBe("23001");
  });

  test("un evento no se puede modificar", async () => {
    await db.transaction((tx) => emit(tx as unknown as Tx, deleted()));
    expect(await sqlState(() => db.execute(sql`UPDATE events SET type = 'otro'`))).toBe("23001");
  });

  test("solo los eventos de ámbito de cuenta admiten workspace nulo", async () => {
    expect(
      await sqlState(() =>
        db.execute(
          sql`INSERT INTO events (type, actor_id, actor_client, payload) VALUES ('member.added', ${world.people.owner}, 'web', '{}')`,
        ),
      ),
    ).toBe(SQLSTATE.checkViolation);
    expect(
      await sqlState(() =>
        db.execute(
          sql`INSERT INTO events (type, actor_id, actor_client, payload) VALUES ('pomodoro.started', ${world.people.owner}, 'cli', '{}')`,
        ),
      ),
    ).toBeUndefined();
  });

  test("un evento de foco lleva siempre su cuenta y, con tarea, su workspace", async () => {
    const { foc } = world.workspaces;
    const { owner } = world.people;
    const { tablero } = world.work.boards;
    const insert = (input: {
      workspace?: string;
      board?: string;
      task?: string;
      actor?: string;
      client?: string;
    }) =>
      pgFailure(() =>
        db.execute(
          sql`INSERT INTO events (workspace_id, board_id, task_id, type, actor_id, actor_client, payload)
              VALUES (${input.workspace ?? null}, ${input.board ?? null}, ${input.task ?? null},
                      'pomodoro.completed', ${input.actor ?? null}, ${input.client ?? "system"}, '{}')`,
        ),
      );
    const task = world.work.tasks.portada.id;
    const noActor = { code: SQLSTATE.checkViolation, constraint: "events_focus_actor_present" };
    expect(await insert({})).toEqual(noActor);
    expect(await insert({ workspace: foc, task })).toEqual(noActor);
    const unscoped = { code: SQLSTATE.checkViolation, constraint: "events_account_scope" };
    expect(await insert({ actor: owner, task })).toEqual(unscoped);
    expect(await insert({ actor: owner, board: tablero.boardId })).toEqual(unscoped);
    expect(await insert({ actor: owner })).toBeUndefined();
    expect(
      await insert({ actor: owner, workspace: foc, board: tablero.boardId, task }),
    ).toBeUndefined();
  });

  test("sin cuenta solo actúan system y automation; la etiqueta de cliente cabe en 40", async () => {
    const insert = (actor: string | null, client: string, label: string | null) =>
      sqlState(() =>
        db.execute(
          sql`INSERT INTO events (workspace_id, type, actor_id, actor_client, client_label, payload)
              VALUES (${world.workspaces.foc}, 'x.y', ${actor}, ${client}, ${label}, '{}')`,
        ),
      );
    expect(await insert(null, "web", null)).toBe(SQLSTATE.checkViolation);
    expect(await insert(null, "system", null)).toBeUndefined();
    expect(await insert(world.people.owner, "mcp", "x".repeat(41))).toBe(SQLSTATE.checkViolation);
    expect(await insert(world.people.owner, "mcp", "x".repeat(40))).toBeUndefined();
    expect(await insert(world.people.owner, "shell", null)).toBe(SQLSTATE.checkViolation);
  });

  test("workspace.deleted nunca lleva workspace, para sobrevivir a la cascada", async () => {
    const scoped = { ...deleted(), workspaceId: world.workspaces.otr };
    await expect(db.transaction((tx) => emit(tx as unknown as Tx, scoped))).rejects.toThrow();
    expect(
      await sqlState(() =>
        db.execute(
          sql`INSERT INTO events (workspace_id, type, actor_id, actor_client, payload) VALUES (${world.workspaces.otr}, 'workspace.deleted', ${world.people.outsider}, 'web', '{}')`,
        ),
      ),
    ).toBe(SQLSTATE.checkViolation);
  });

  test("la etiqueta de cliente cuenta caracteres, no unidades UTF-16", async () => {
    const label = "\u{1F600}".repeat(40);
    const event = {
      ...deleted(),
      actor: { userId: world.people.owner, client: "mcp" as const, clientLabel: label },
    };
    await db.transaction((tx) => emit(tx as unknown as Tx, event));
    const tooLong = { ...event, actor: { ...event.actor, clientLabel: label + "x" } };
    await expect(db.transaction((tx) => emit(tx as unknown as Tx, tooLong))).rejects.toThrow();
  });

  test("emit valida el payload y el actor antes de insertar", async () => {
    const bad = { ...deleted(), payload: { workspaceId: "no-uuid", key: "OTR", memberIds: [] } };
    await expect(db.transaction((tx) => emit(tx as unknown as Tx, bad))).rejects.toThrow();
    const anonymous = { ...deleted(), actor: { userId: null, client: "web" as const } };
    await expect(db.transaction((tx) => emit(tx as unknown as Tx, anonymous))).rejects.toThrow();
    expect(await counts()).toEqual({ events: 0, outbox: 0 });
  });

  test("fila 25: ni events ni event_outbox se vacían con TRUNCATE", async () => {
    await db.transaction((tx) => emit(tx as unknown as Tx, deleted()));
    expect(await sqlState(() => db.execute(sql`TRUNCATE events CASCADE`))).toBe(
      SQLSTATE.restrictViolation,
    );
    expect(await sqlState(() => db.execute(sql`TRUNCATE event_outbox`))).toBe(
      SQLSTATE.restrictViolation,
    );
    expect(await counts()).toEqual({ events: 1, outbox: 1 });
  });

  test("borrar un workspace borra en cascada sus eventos y su outbox", async () => {
    await db.execute(
      sql`INSERT INTO events (workspace_id, type, actor_id, actor_client, payload) VALUES (${world.workspaces.otr}, 'x.y', ${world.people.outsider}, 'web', '{}')`,
    );
    // Último caso del archivo: borra OTR del mundo.
    await db.execute(sql`DELETE FROM organization WHERE key = 'OTR'`);
    expect(
      await db.select().from(events).where(eq(events.workspaceId, world.workspaces.otr)),
    ).toEqual([]);
    expect(await counts()).toEqual({ events: 0, outbox: 0 });
  });
});
