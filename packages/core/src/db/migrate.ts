// Servicio `migrate` (TRD §11): aplica las migraciones de Drizzle y termina. Sale con 1 si fallan,
// para que web y worker no arranquen sobre un esquema a medias.
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { loadEnvOrExit } from "../env";
import { createLogger } from "../log";

const env = loadEnvOrExit("migrate");
const log = createLogger({ service: "migrate", level: env.LOG_LEVEL });
const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));
// Un destino que acepta TCP pero no responde no debe dejar el despliegue esperando para siempre.
const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 1,
  connectionTimeoutMillis: 10_000,
});

try {
  await migrate(drizzle({ client: pool }), { migrationsFolder });
  log.info("migraciones aplicadas");
} catch (error) {
  log.error({ err: error }, "las migraciones fallaron");
  process.exitCode = 1;
} finally {
  await pool.end();
}
