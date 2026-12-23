// Consumidor único del outbox (TRD §7, punto 5). El worker lo ejecuta al recibir un NOTIFY, al
// arrancar, al recuperar la conexión LISTEN y cada 30 s. Cada pasada toma filas en orden de `seq`
// (`FOR UPDATE SKIP LOCKED`, lotes de 500): carga el evento, lo valida con el catálogo, lo entrega
// (`deliver`), lo encola (`enqueue`, `event.process` en pg-boss con esta misma transacción) y borra
// la fila, todo en una transacción. Si algo falla, la transacción se deshace, jobs incluidos, y el
// lote entero se vuelve a entregar en la siguiente pasada: por el socket puede llegar repetido y el
// cliente lo descarta por id (D23), pero se encola una sola vez, porque solo se encola al borrar su
// fila. Sin ventana de tiempo ni de distancia: un evento pendiente se entrega aunque sea antiguo.
import { asc, eq, inArray, sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client";
import { eventOutbox, events } from "../db/schema/events";
import { eventPayloads, type EventPayload, type EventType } from "./catalog";

interface Envelope {
  id: string;
  seq: number;
  /** ISO 8601 en UTC, con microsegundos. */
  createdAt: string;
  workspaceId: string | null;
  projectId: string | null;
  boardId: string | null;
  taskId: string | null;
  actorId: string | null;
  actorClient: string;
  clientLabel: string | null;
}

/** Evento confirmado y validado, con el payload tipado según su tipo. */
export type StoredEvent = {
  [T in EventType]: Envelope & { type: T; payload: EventPayload<T> };
}[EventType];

export const OUTBOX_BATCH = 500;

export interface DrainOptions {
  batch?: number;
  /** Un evento que no valida con el catálogo: se avisa y su fila se borra para no atascar la cola. */
  onInvalid: (eventId: string, problem: string) => void;
  /** Encola el evento con la transacción de la pasada (`Jobs.enqueueEventProcess`). Obligatorio:
   * ningún consumidor puede borrar filas sin encolar. */
  enqueue: (tx: Tx, event: StoredEvent) => Promise<void>;
}

const isEventType = (type: string): type is EventType => Object.hasOwn(eventPayloads, type);

/** Columnas de un evento guardado, con el instante como sale por el socket. */
export const storedColumns = {
  id: events.id,
  seq: events.seq,
  createdAt: sql<string>`to_char(${events.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
  type: events.type,
  workspaceId: events.workspaceId,
  projectId: events.projectId,
  boardId: events.boardId,
  taskId: events.taskId,
  actorId: events.actorId,
  actorClient: events.actorClient,
  clientLabel: events.clientLabel,
  payload: events.payload,
};

/** La fila validada con el catálogo, o qué le pasa. */
export function parseStored(
  row: Envelope & { type: string; payload: unknown },
): StoredEvent | string {
  const schema = isEventType(row.type) ? eventPayloads[row.type] : undefined;
  if (schema === undefined) return "tipo desconocido";
  const parsed = schema.safeParse(row.payload);
  return parsed.success ? ({ ...row, payload: parsed.data } as StoredEvent) : "payload no válido";
}

/** Una pasada completa: lotes hasta vaciar el outbox. Devuelve cuántas filas consumió. */
export async function drainOutbox(
  db: Db,
  deliver: (event: StoredEvent) => Promise<void>,
  options: DrainOptions,
): Promise<number> {
  const batch = options.batch ?? OUTBOX_BATCH;
  let total = 0;
  for (;;) {
    const taken = await db.transaction(async (tx) => {
      // Entregar un lote puede pasar del límite de las transacciones de `core` (y esperar a la
      // compuerta del worker). Esta no emite eventos, así que no lo necesita (TRD §7).
      await tx.execute(sql`SET LOCAL transaction_timeout = 0`);
      const rows = await tx
        .select(storedColumns)
        .from(eventOutbox)
        .innerJoin(events, eq(events.id, eventOutbox.eventId))
        .orderBy(asc(events.seq))
        .limit(batch)
        .for("update", { of: eventOutbox, skipLocked: true });
      for (const row of rows) {
        const event = parseStored(row);
        if (typeof event === "string") {
          options.onInvalid(row.id, event);
          continue;
        }
        await deliver(event);
        await options.enqueue(tx, event);
      }
      if (rows.length > 0) {
        await tx.delete(eventOutbox).where(
          inArray(
            eventOutbox.eventId,
            rows.map((row) => row.id),
          ),
        );
      }
      return rows.length;
    });
    total += taken;
    if (taken < batch) return total;
  }
}
