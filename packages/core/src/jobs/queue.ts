// Cola de jobs (pg-boss, TRD §7 punto 4). El consumidor del outbox encola `event.process` con la
// conexión de su transacción (`fromDrizzle`): el job existe si y solo si se borró la fila del
// outbox, así que cada evento se encola exactamente una vez aunque se reentregue por el socket.
// Aquí vive todo lo de pg-boss para que el worker no tenga SQL propio.
import { PgBoss, fromDrizzle } from "pg-boss";
import { type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "../db/client";
import { errorDiagnostics } from "../error-diagnostics";
import type { createLogger } from "../log";

export const EVENT_PROCESS = "event.process";

/** Carga de `event.process`: el evento se relee de `events` al procesarlo. */
export const eventProcessData = z.object({
  eventId: z.uuid(),
  seq: z.number().int().positive(),
});
export type EventProcessData = z.infer<typeof eventProcessData>;

export interface JobsOptions {
  log: ReturnType<typeof createLogger>;
  /** Conexiones propias de pg-boss (sondeo y mantenimiento); las del encolado son del outbox. */
  max?: number;
  /** Sondeo de `event.process` (TRD §7: 1 s, para que los avisos lleguen rápido). */
  pollingIntervalSeconds?: number;
}

export interface Jobs {
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Encola `event.process` dentro de `tx`: si la transacción se deshace, el job también. */
  enqueueEventProcess(tx: Tx, event: { id: string; seq: number }): Promise<void>;
  /** Procesa `event.process`; un job cuya carga no valida falla sin llamar a `handler`. */
  onEventProcess(handler: (data: EventProcessData) => Promise<void>): Promise<void>;
}

export function createJobs(url: string, options: JobsOptions): Jobs {
  const { log } = options;
  const boss = new PgBoss({ connectionString: url, max: options.max ?? 2 });
  boss.on("error", (error: unknown) => {
    // Sin mensajes: un error de la base lleva los parámetros de la consulta (ESTANDARES §5). Los
    // fallos de sondeo llegan como objeto plano: de ellos, solo su código y su cola.
    const plain = typeof error === "object" && error !== null && !(error instanceof Error);
    const safe = plain
      ? Object.fromEntries(
          ["code", "queue", "name"].flatMap((key) => {
            const value = (error as Record<string, unknown>)[key];
            return typeof value === "string" ? [[key, value]] : [];
          }),
        )
      : errorDiagnostics(error, { messages: false });
    log.error({ error: safe }, "pg-boss");
  });
  return {
    async start() {
      await boss.start();
      await boss.createQueue(EVENT_PROCESS);
    },
    async stop() {
      await boss.stop({ graceful: true, timeout: 5_000 });
    },
    async enqueueEventProcess(tx, event) {
      const data: EventProcessData = { eventId: event.id, seq: event.seq };
      // node-postgres y PGlite devuelven `rows`; el tipo genérico de Drizzle no lo sabe.
      const inTx = {
        execute: async (query: unknown) =>
          (await tx.execute(query as SQL)) as unknown as { rows: unknown[] },
      };
      // `null`: una política de la cola descartó el job. Sin job no se puede borrar la fila.
      const id = await boss.send(EVENT_PROCESS, data, { db: fromDrizzle(inTx, sql) });
      if (id === null) throw new Error(`event.process no se encoló (evento ${event.id})`);
    },
    async onEventProcess(handler) {
      await boss.work(
        EVENT_PROCESS,
        // Sondeo de 1 s en reposo; con trabajo pendiente, sin pausa entre jobs (un lote del outbox
        // no se procesa a uno por segundo).
        { pollingIntervalSeconds: options.pollingIntervalSeconds ?? 1, burstWhenBatchFull: true },
        async (jobs) => {
          for (const job of jobs) await handler(eventProcessData.parse(job.data));
        },
      );
    },
  };
}
