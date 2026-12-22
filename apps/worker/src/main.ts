// Arranque del worker: variables, logger, base, Better Auth (solo para leer sesiones) y servidor.
// Si la configuración no vale, sale con 1 nombrando la variable (README, «Variables de entorno»).
import {
  connectDb,
  createAuth,
  createJobs,
  createLogger,
  errorDiagnostics,
  loadEnvOrExit,
  processEvent,
} from "@foco/core";
import { startWorker } from "./worker";

const env = loadEnvOrExit("worker");
const log = createLogger({ service: "worker", level: env.LOG_LEVEL });
const connection = connectDb(env.DATABASE_URL, {
  onIdleError: (error) =>
    log.warn(
      { error: errorDiagnostics(error, { messages: false }) },
      "se cayó una conexión inactiva a Postgres",
    ),
});
// El worker no registra cuentas ni envía emails: solo valida cookies de sesión contra la base.
const noMail = () => Promise.reject(new Error("el worker no envía emails de cuenta"));
const auth = createAuth({
  db: connection.db,
  secret: env.BETTER_AUTH_SECRET,
  appUrl: env.APP_URL,
  signupEmails: [],
  mailer: { verifyEmail: noMail, resetPassword: noMail },
  log,
});

// Cola de jobs (pg-boss): `event.process` lo encola el consumidor del outbox. En F0 no tiene efectos
// (TRD §7, punto 4): relee el evento y termina.
const jobs = createJobs(env.DATABASE_URL, { log });
await jobs.start();
await jobs.onEventProcess(async ({ eventId }) => {
  if ((await processEvent(connection.db, { eventId })) === "skipped") {
    log.warn({ eventId }, "event.process de un evento que ya no existe o no valida");
  }
});

const worker = startWorker({
  db: connection.db,
  auth,
  appUrl: env.APP_URL,
  wsPath: env.WS_PATH,
  port: env.WORKER_PORT,
  log,
  listenUrl: env.DATABASE_URL,
  enqueue: jobs.enqueueEventProcess,
});
log.info({ port: worker.port, path: env.WS_PATH }, "worker escuchando");

let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    void (async () => {
      await worker.stop();
      await jobs.stop();
      await connection.close();
      process.exit(0);
    })();
  });
}
