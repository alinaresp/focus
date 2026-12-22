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
      const rows = await tx
        .select({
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
        })
        .from(eventOutbox)
        .innerJoin(events, eq(events.id, eventOutbox.eventId))
        .orderBy(asc(events.seq))
        .limit(batch)
        .for("update", { of: eventOutbox, skipLocked: true });
      for (const row of rows) {
        const schema = isEventType(row.type) ? eventPayloads[row.type] : undefined;
        const parsed = schema?.safeParse(row.payload);
        if (parsed === undefined || !parsed.success) {
          options.onInvalid(
            row.id,
            parsed === undefined ? "tipo desconocido" : "payload no válido",
          );
          continue;
        }
        const event = { ...row, payload: parsed.data } as StoredEvent;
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
