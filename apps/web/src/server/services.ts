// Servicios del proceso web. Se crean al arrancar el servidor (instrumentation.ts) y no al compilar:
// `next build` importa las rutas sin variables de entorno. Si la configuración no vale, el proceso
// sale con 1 antes de aceptar peticiones.
import { createApiCaller, createApiHandler, sessionReaderFrom } from "@foco/api";
import {
  connectDb,
  createAuth,
  createDevMailbox,
  createLogger,
  createSessionLimiter,
  loadEnvOrExit,
} from "@foco/core";
import { chooseTransport, createMailer } from "@foco/email";

function build() {
  const env = loadEnvOrExit("web");
  const log = createLogger({ service: "web", level: env.LOG_LEVEL });
  const { db } = connectDb(env.DATABASE_URL, {
    onIdleError: (error) => log.warn({ err: error }, "se cayó una conexión inactiva a Postgres"),
  });
  // El buzón de desarrollo (TRD D32) no existe en producción: allí /dev/buzon da 404.
  const mailbox = env.FOCO_ENV === "production" ? null : createDevMailbox(db, env.FOCO_ENV);
  const mailer = createMailer(
    chooseTransport({
      focoEnv: env.FOCO_ENV,
      resendApiKey: env.RESEND_API_KEY,
      from: env.EMAIL_FROM,
      mailbox: () => createDevMailbox(db, env.FOCO_ENV),
    }),
  );
  const auth = createAuth({
    db,
    secret: env.BETTER_AUTH_SECRET,
    appUrl: env.APP_URL,
    signupEmails: env.FOCO_SIGNUP_EMAILS,
    mailer,
    log,
  });
  // Un cupo por sesión (D51) para la API y las páginas, que también lo mira antes de leer la base.
  const limiter = createSessionLimiter();
  const apiOptions = {
    services: { db, appUrl: env.APP_URL, signupEmails: env.FOCO_SIGNUP_EMAILS, mailer },
    readSession: sessionReaderFrom(auth, db, limiter),
    log,
    limiter,
  };
  const api = createApiHandler(apiOptions);
  /** El router llamado desde una página, con la sesión de sus cabeceras. */
  const callApi = createApiCaller(apiOptions);
  return { env, log, db, auth, api, callApi, mailbox };
}

type Server = ReturnType<typeof build>;
const KEY = Symbol.for("foco.web.server");

/** Un solo juego de servicios por proceso (también tras recargas de `next dev`). */
export function server(): Server {
  const holder = globalThis as { [KEY]?: Server };
  holder[KEY] ??= build();
  return holder[KEY];
}
