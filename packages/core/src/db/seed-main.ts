// `bun run db:seed` (README): comprueba que la base es local y de desarrollo antes de conectar.
import { connectDb } from "./connect";
import { createLogger } from "../log";
import { runSeed, SeedConflict, seedRefusal } from "./seed";

const refusal = seedRefusal(process.env);
if (refusal !== null) {
  console.error(`[seed] la semilla no se ejecuta: ${refusal}`);
  process.exit(1);
}
// `seedRefusal` ya comprobó DATABASE_URL tal como la lee node-postgres (también un socket Unix, que
// el esquema de los servicios no admite).
const databaseUrl = process.env["DATABASE_URL"]!;
const log = createLogger({ service: "seed" });
const { db, close } = connectDb(databaseUrl, {
  max: 2,
  onIdleError: (error) => log.warn({ err: error }, "conexión inactiva caída"),
});
try {
  await runSeed(db, log);
} catch (error) {
  if (error instanceof SeedConflict) log.error(`la semilla no se aplicó: ${error.message}`);
  else log.error({ err: error }, "la semilla falló");
  process.exitCode = 1;
} finally {
  await close();
}
