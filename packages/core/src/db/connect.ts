// Conexión de un servicio (web, worker) a Postgres con node-postgres: el mismo esquema y la misma
// convención de nombres que los tests, con un tiempo máximo para conectar.
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { type Db, schema, TRANSACTION_TIMEOUT_S } from "./client";

export interface DbConnection {
  db: Db;
  close(): Promise<void>;
}

export interface ConnectOptions {
  max?: number;
  /** Una conexión inactiva que se cae (Postgres reinicia, la red corta). El pool la descarta y abre
   * otra en la siguiente consulta; sin este aviso, Node trataría el error como no capturado. */
  onIdleError: (error: Error) => void;
}

export function connectDb(url: string, options: ConnectOptions): DbConnection {
  const pool = new Pool({
    connectionString: url,
    max: options.max ?? 10,
    connectionTimeoutMillis: 10_000,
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
