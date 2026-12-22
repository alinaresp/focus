// Servicio `migrate` (TRD §11, §13): aplica las migraciones de Drizzle y termina. Sale con 1 si
// fallan, para que web y worker no arranquen sobre un esquema a medias.
import { loadEnvOrExit } from "../env";
import { createLogger } from "../log";
import { runMigrations } from "./migrations";

const env = loadEnvOrExit("migrate");
const log = createLogger({ service: "migrate", level: env.LOG_LEVEL });
process.exitCode = (await runMigrations(env.DATABASE_URL, { log })) ? 0 : 1;
