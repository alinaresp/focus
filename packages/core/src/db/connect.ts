// Conexión de un servicio (web, worker) a Postgres con node-postgres: el mismo esquema y la misma
// convención de nombres que los tests, con un tiempo máximo para conectar.
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, Pool, type PoolClient, type PoolConfig } from "pg";
import { type Db, schema, TRANSACTION_TIMEOUT_S } from "./client";

export interface DbConnection {
  db: Db;
  close(): Promise<void>;
}

export interface ConnectOptions {
  max?: number;
  /** Lo más que espera una respuesta de la base; 45 s, más de lo que dura una transacción. */
  queryTimeoutMs?: number;
  /** Una conexión inactiva que se cae (Postgres reinicia, la red corta). El pool la descarta y abre
   * otra en la siguiente consulta; sin este aviso, Node trataría el error como no capturado. */
  onIdleError: (error: Error) => void;
}

const QUERY_TIMEOUT_MS = 45_000;

const isBegin = (query: unknown) => {
  const text =
    typeof query === "object" && query !== null ? (query as { text?: unknown }).text : query;
  return typeof text === "string" && /^begin\b/i.test(text);
};

/** Una conexión que no contesta a tiempo se cierra: una red que corta sin avisar no da error, y
 * node-postgres la devolvería al pool para que se colgara también quien venga después. */
class GuardedClient extends Client {
  override query = ((...args: unknown[]) => {
    const result: unknown = (super.query as (...input: unknown[]) => unknown)(...args);
    if (result instanceof Promise) {
      result.catch((error: unknown) => {
        if (error instanceof Error && error.message === "Query read timeout") {
          void this.end().catch(() => undefined);
        }
        // Drizzle solo devuelve la conexión de una transacción que llegó a empezar: si falla el
        // `begin`, el pool la contaría como prestada para siempre.
        if (isBegin(args[0])) (this as unknown as PoolClient).release(true);
      });
    }
    return result;
  }) as Client["query"];
}

export function connectDb(url: string, options: ConnectOptions): DbConnection {
  const pool = new Pool({
    connectionString: url,
    max: options.max ?? 10,
    connectionTimeoutMillis: 10_000,
    // Una conexión en silencio se comprueba a los 10 s.
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    query_timeout: options.queryTimeoutMs ?? QUERY_TIMEOUT_MS,
    Client: GuardedClient as PoolConfig["Client"],
    // Postgres corta la conexión de la transacción que se pase, y nada de ella se confirma.
    options: `-c transaction_timeout=${TRANSACTION_TIMEOUT_S}s`,
  });
  pool.on("error", options.onIdleError);
  // Una conexión prestada (una transacción esperando a otra cosa) que se cae: pg-pool quita su
  // manejador de errores al prestarla, y sin este el error tumbaría el proceso. Así solo falla la
  // consulta siguiente de quien la tiene, que la transacción deshace y reintenta.
  // Solo mientras está prestada: inactiva, el error ya llega al pool (y se avisaría dos veces).
  pool.on("acquire", (client) => {
    client.on("error", options.onIdleError);
  });
  pool.on("release", (_error, client) => {
    client.off("error", options.onIdleError);
  });
  const db = drizzle({ client: pool, schema, casing: "snake_case" });
  return { db, close: () => pool.end() };
}
