// Postgres real del servicio de compose con una base efímera por archivo de test (TRD D29), para lo
// que PGlite, con una sola sesión, no puede mostrar: varias conexiones y transacciones concurrentes.
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { schema } from "../src/db/client";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

/** `sessionSql`: se ejecuta en cada conexión nueva (p. ej., otro aislamiento por defecto). */
export async function createPgTestDb(options: { sessionSql?: string; max?: number } = {}) {
  const base = process.env["DATABASE_URL"];
  if (base === undefined || base === "") {
    throw new Error("Los tests contra Postgres real necesitan DATABASE_URL (contenedor dev o CI)");
  }
  const name = `foco_test_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const admin = new Pool({ connectionString: base, max: 1, connectionTimeoutMillis: 10_000 });
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(base);
  url.pathname = `/${name}`;
  const pool = new Pool({
    connectionString: url.toString(),
    max: options.max ?? 4,
    connectionTimeoutMillis: 10_000,
  });
  const sessionSql = options.sessionSql;
  if (sessionSql !== undefined) pool.on("connect", (client) => void client.query(sessionSql));
  const db = drizzle({ client: pool, schema, casing: "snake_case" });
  try {
    await migrate(db, { migrationsFolder });
  } catch (error) {
    await pool.end();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
    throw error;
  }
  const close = async () => {
    await pool.end();
    // `pool.end()` puede resolver con alguna conexión aún cerrándose: si FORCE la corta, su error
    // llega sin nadie que lo escuche. Se espera (un máximo) a que se vayan solas.
    for (let i = 0; i < 100; i++) {
      const { rows } = await admin.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1",
        [name],
      );
      if ((rows[0]?.n ?? 0) === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  };
  /** URL de la base efímera, para conexiones propias (LISTEN). */
  return Object.assign(db, { close, url: url.toString() });
}

/**
 * Espera a que otra conexión de la base de test esté en `pg_sleep` (un trigger lento de test) o
 * esperando un candado del tipo dado: así una carrera empieza siempre en el punto buscado, sin
 * esperas fijas que fallan en una máquina lenta.
 */
export async function waitForBackend(
  db: Awaited<ReturnType<typeof createPgTestDb>>,
  what: "PgSleep" | "advisory" | "transactionid" | "tuple",
  count = 1,
): Promise<void> {
  for (let i = 0; i < 500; i++) {
    const result = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event = ${what}`,
    );
    if ((result.rows[0]?.n ?? 0) >= count) return;
    await Bun.sleep(10);
  }
  throw new Error(`ninguna conexión esperando ${what}`);
}

/** Espera a que otra conexión esté parada por el candado de esta transacción, y no por otro. */
export async function waitForBlockedBy(
  db: Awaited<ReturnType<typeof createPgTestDb>>,
  blocker: Parameters<Parameters<typeof db.transaction>[0]>[0],
): Promise<void> {
  const own = await blocker.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
  const pid = own.rows[0]!.pid;
  for (let i = 0; i < 500; i++) {
    const result = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND ${pid} = ANY (pg_blocking_pids(pid))`,
    );
    if ((result.rows[0]?.n ?? 0) > 0) return;
    await Bun.sleep(10);
  }
  throw new Error(`ninguna conexión parada por la transacción ${pid}`);
}
