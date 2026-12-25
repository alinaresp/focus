// Envoltorios de los casos de uso (ESTANDARES §1.2 y §4). Un caso de uso de escritura corre en su
// propia transacción y debe emitir al menos un evento: si no lo hace, lanza `MissingEventError` y
// la transacción se deshace, así que ningún cambio de dominio queda sin su evento. Los de lectura
// no pueden escribir.
import { sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client";
import { inUuids } from "../db/in-uuids";
import { events } from "../db/schema/events";
import type { EventType } from "../events/catalog";
import { emit, emitAll, type EmittedEvent, type NewEvent } from "../events/emit";

export const USE_CASE = Symbol.for("foco.useCase");

export interface UseCaseInfo {
  kind: "read" | "write";
  name: string;
}

export interface WriteContext {
  tx: Tx;
  emit: <T extends EventType>(event: NewEvent<T>) => Promise<EmittedEvent>;
  emitAll: <T extends EventType>(list: readonly NewEvent<T>[]) => Promise<EmittedEvent[]>;
}

export class MissingEventError extends Error {
  override readonly name = "MissingEventError";
  constructor(useCase: string) {
    super(`el caso de uso ${useCase} escribió sin emitir ningún evento`);
  }
}

/**
 * Lo lanza un caso de uso de escritura que, tras leer con sus bloqueos, ve que no hay nada que
 * cambiar (guardar los mismos valores). La transacción se deshace, así que nada escrito queda sin su
 * evento, y la llamada devuelve `result` sin emitir.
 */
export class NothingChanged<O> {
  constructor(readonly result: O) {}
}

export type UseCase<I, O> = ((db: Db, input: I) => Promise<O>) & { [USE_CASE]: UseCaseInfo };

/**
 * Transacción de un caso de uso: todo lo que escribe, eventos incluidos, se confirma junto. Siempre
 * en READ COMMITTED, sea cual sea el nivel por defecto del servidor: los bloqueos de los casos de
 * uso (TRD D29, D43) cuentan con que cada sentencia tras esperar un bloqueo vea lo confirmado.
 */
export function withTransaction<T>(db: Db, run: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(run, { isolationLevel: "read committed" });
}

export function writeUseCase<I, O>(
  name: string,
  run: (ctx: WriteContext, input: I) => Promise<O>,
): UseCase<I, O> {
  const operation = (db: Db, input: I): Promise<O> =>
    withTransaction(db, async (tx) => {
      const emitted: string[] = [];
      const ctx: WriteContext = {
        tx,
        emit: async (event) => {
          const result = await emit(tx, event);
          emitted.push(result.id);
          return result;
        },
        emitAll: async (list) => {
          const results = await emitAll(tx, list);
          for (const { id } of results) emitted.push(id);
          return results;
        },
      };
      const result = await run(ctx, input);
      // Se cuenta en la base, no en memoria: un savepoint deshecho pudo borrar lo emitido.
      const [kept] =
        emitted.length === 0
          ? [{ n: 0 }]
          : await tx
              .select({ n: sql<number>`count(*)::int` })
              .from(events)
              .where(inUuids(events.id, emitted));
      if ((kept?.n ?? 0) === 0) throw new MissingEventError(name);
      return result;
    }).catch((error: unknown) => {
      if (error instanceof NothingChanged) return error.result as O;
      throw error;
    });
  return Object.assign(operation, { [USE_CASE]: { kind: "write", name } as UseCaseInfo });
}

/** Caso de uso de lectura: corre en una transacción `READ ONLY`, así que Postgres rechaza
 * cualquier escritura y nada puede cambiar sin pasar por `writeUseCase`; y `REPEATABLE READ`, así
 * que todas sus consultas ven la misma instantánea (columnas y tarjetas de un tablero, los grupos
 * de Mis tareas). En solo lectura no hay fallos de serialización. */
export function readUseCase<I, O>(
  name: string,
  run: (tx: Tx, input: I) => Promise<O>,
): UseCase<I, O> {
  const operation = (db: Db, input: I) =>
    db.transaction(
      async (tx) => {
        // Llamado con una transacción abierta, Drizzle abre un savepoint e ignora `accessMode`.
        // node-postgres y PGlite devuelven `rows`; el tipo genérico de Drizzle no lo sabe.
        const result = (await tx.execute(
          sql`SELECT current_setting('transaction_read_only') AS ro`,
        )) as unknown as { rows: { ro: string }[] };
        const [mode] = result.rows;
        if (mode?.ro !== "on")
          throw new Error(`${name}: un caso de uso de lectura necesita READ ONLY`);
        return run(tx, input);
      },
      { accessMode: "read only", isolationLevel: "repeatable read" },
    );
  return Object.assign(operation, { [USE_CASE]: { kind: "read", name } as UseCaseInfo });
}
