// Conexión de un servicio (web, worker) a Postgres con node-postgres: el mismo esquema y la misma
// convención de nombres que los tests, con un tiempo máximo para conectar.
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { type Db, schema } from "./client";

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
  });
  pool.on("error", options.onIdleError);
  const db = drizzle({ client: pool, schema, casing: "snake_case" });
  return { db, close: () => pool.end() };
}
