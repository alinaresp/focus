// Cola de jobs (pg-boss, TRD §7 punto 4). El consumidor del outbox encola `event.process` con la
// conexión de su transacción (`fromDrizzle`): el job existe si y solo si se borró la fila del
// outbox, así que cada evento se encola exactamente una vez aunque se reentregue por el socket.
// Aquí vive todo lo de pg-boss para que el worker no tenga SQL propio.
import { type JobWithMetadata, PgBoss, fromDrizzle } from "pg-boss";
import { type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "../db/client";
import { errorDiagnostics } from "../error-diagnostics";
import { DeliveryStopped, type StoredEvent } from "../events/outbox";
import { runningTimer } from "../focus/timer";
import type { createLogger } from "../log";

export const EVENT_PROCESS = "event.process";
/** Cierra una sesión de foco al llegar a cero (TRD §11). */
export const FOCUS_COMPLETE = "pomodoro.complete";

/** Carga de `event.process`: el evento se relee de `events` al procesarlo. */
export const eventProcessData = z.object({
  eventId: z.uuid(),
  seq: z.number().int().positive(),
});
export type EventProcessData = z.infer<typeof eventProcessData>;

/** Carga de `pomodoro.complete`: una sesión en una generación de su temporizador. */
export const focusCompleteData = z.object({
  sessionId: z.uuid(),
  generation: z.number().int().nonnegative(),
});
export type FocusCompleteData = z.infer<typeof focusCompleteData>;

/** La cola no admite ningún job: el fallo no es del evento que se iba a encolar, así que no cuenta como
 * intento suyo y la pasada del outbox se deshace entera (D95). */
export class QueueUnavailable extends DeliveryStopped {
  override name = "QueueUnavailable";
}

/** Un solo job por tramo, aunque varios eventos atrasados vean la misma generación. */
const timerKey = (timer: FocusCompleteData) => `${timer.sessionId}:${timer.generation}`;

export interface JobsOptions {
  log: ReturnType<typeof createLogger>;
  /** Conexiones propias de pg-boss (sondeo y mantenimiento); las del encolado son del outbox. */
  max?: number;
  /** Sondeo de cada cola (TRD §7: 1 s, para que avisos y fin de sesión lleguen rápido). */
  pollingIntervalSeconds?: number;
}

export type QueuedEvent = Pick<StoredEvent, "id" | "seq" | "type" | "payload">;

export interface Jobs {
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Encola los jobs de un evento dentro de `tx` (si se deshace, ellos también): `event.process`
   * siempre y, si una sesión de foco echa a andar, `pomodoro.complete` para cuando llegue a cero.
   * Lanza `QueueUnavailable` si la cola no admite tampoco otro job. */
  enqueueEvent(tx: Tx, event: QueuedEvent): Promise<void>;
  /** Procesa `event.process`; un job cuya carga no valida falla sin llamar a `handler`. */
  onEventProcess(handler: (data: EventProcessData) => Promise<void>): Promise<void>;
  /** Procesa `pomodoro.complete`; si `handler` devuelve `retryAt`, lo reprograma para entonces. */
  onFocusComplete(
    handler: (data: FocusCompleteData) => Promise<{ retryAt: string | null }>,
  ): Promise<void>;
}

export function createJobs(url: string, options: JobsOptions): Jobs {
  const { log } = options;
  // `query_timeout` y `keepAlive` van tal cual al pool de node-postgres: un corte de red silencioso no
  // deja la cola callada. Dos minutos: el mantenimiento de pg-boss puede tardar.
  const connection = {
    connectionString: url,
    max: options.max ?? 2,
    query_timeout: 120_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  };
  const boss = new PgBoss(connection);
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
  /** Un job que falla queda en el log, sin el mensaje del error, y pg-boss lo reintenta. */
  const logged = async <T>(job: JobWithMetadata<unknown>, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      log.error(
        {
          queue: job.name,
          jobId: job.id,
          attempt: job.retryCount + 1,
          last: job.retryCount >= job.retryLimit,
          error: errorDiagnostics(error, { messages: false }),
        },
        "job fallido",
      );
      throw error;
    }
  };
  // Sondeo de 1 s en reposo; con trabajo pendiente, sin pausa entre jobs (un lote del outbox no se
  // procesa a uno por segundo).
  const work = {
    pollingIntervalSeconds: options.pollingIntervalSeconds ?? 1,
    burstWhenBatchFull: true,
    includeMetadata: true,
  } as const;
  /** La conexión de `tx`, como la pide pg-boss. */
  const within = (tx: Tx) =>
    fromDrizzle(
      {
        // node-postgres y PGlite devuelven `rows`; el tipo genérico de Drizzle no lo sabe.
        execute: async (query: unknown) =>
          (await tx.execute(query as SQL)) as unknown as { rows: unknown[] },
      },
      sql,
    );
  const sendJobs = async (tx: Tx, event: QueuedEvent): Promise<void> => {
    const data: EventProcessData = { eventId: event.id, seq: event.seq };
    const db = within(tx);
    // `null`: una política de la cola descartó el job. Sin job no se puede borrar la fila.
    const id = await boss.send(EVENT_PROCESS, data, { db });
    if (id === null) throw new Error(`event.process no se encoló (evento ${event.id})`);
    if (event.type !== "pomodoro.started" && event.type !== "pomodoro.resumed") return;
    // La sesión como está ahora: si ya se pausó o se cerró, no hay nada que programar.
    const { sessionId } = event.payload as { sessionId: string };
    const timer = await runningTimer(tx, sessionId);
    if (timer === null) return;
    const complete: FocusCompleteData = { sessionId, generation: timer.generation };
    await boss.send(FOCUS_COMPLETE, complete, {
      db,
      startAfter: timer.at,
      singletonKey: timerKey(complete),
    });
  };
  /** Encola el job de un evento que no existe y lo deshace: falla si la base no deja encolar nada, o si
   * lo descarta sin decirlo. */
  const probe = async (tx: Tx): Promise<void> => {
    const undo = new Error("prueba de la cola");
    const other: EventProcessData = { eventId: crypto.randomUUID(), seq: 1 };
    await tx
      .transaction(async (inner) => {
        const id = await boss.send(EVENT_PROCESS, other, { db: within(inner) });
        if (id === null) throw new Error("la cola descarta los jobs");
        throw undo;
      })
      .catch((error: unknown) => {
        if (error !== undo) throw error;
      });
  };
  return {
    async start() {
      await boss.start();
      // Un fallo de la base no pierde un job: reintenta durante unos minutos, cada vez más espaciado.
      const retries = {
        retryLimit: 10,
        retryDelay: 1,
        retryBackoff: true,
        retryDelayMax: 60,
      };
      await boss.createQueue(EVENT_PROCESS, retries);
      // `short`: con la misma clave, un solo job en espera (TRD H9).
      await boss.createQueue(FOCUS_COMPLETE, { policy: "short", ...retries });
      // `createQueue` no cambia una que ya existía.
      for (const queue of [EVENT_PROCESS, FOCUS_COMPLETE]) await boss.updateQueue(queue, retries);
    },
    async stop() {
      await boss.stop({ graceful: true, timeout: 5_000 });
    },
    async enqueueEvent(tx, event) {
      try {
        // En su propio punto de guardado: tras un error de la base, `tx` aún sirve para probar la cola.
        await tx.transaction((inner) => sendJobs(inner, event));
      } catch (error) {
        try {
          await probe(tx);
        } catch (cause) {
          throw new QueueUnavailable("la cola no admite jobs", { cause });
        }
        throw error;
      }
    },
    async onEventProcess(handler) {
      await boss.work(EVENT_PROCESS, work, async (jobs) => {
        for (const job of jobs) {
          await logged(job, async () => handler(eventProcessData.parse(job.data)));
        }
      });
    },
    async onFocusComplete(handler) {
      await boss.work(FOCUS_COMPLETE, work, async (jobs) => {
        for (const job of jobs) {
          await logged(job, async () => {
            const data = focusCompleteData.parse(job.data);
            const { retryAt } = await handler(data);
            if (retryAt === null) return;
            await boss.send(FOCUS_COMPLETE, data, {
              startAfter: retryAt,
              singletonKey: timerKey(data),
            });
          });
        }
      });
    },
  };
}
