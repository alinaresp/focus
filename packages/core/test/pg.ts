// Postgres real del servicio de compose con una base efímera por archivo de test (TRD D29), para lo
// que PGlite, con una sola sesión, no puede mostrar: varias conexiones y transacciones concurrentes.
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { schema } from "../src/db/client";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

/** `sessionSql`: se ejecuta en cada conexión nueva (p. ej., otro aislamiento por defecto). */
export async function createPgTestDb(options: { sessionSql?: string } = {}) {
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
    max: 4,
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
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  };
  return Object.assign(db, { close });
}
