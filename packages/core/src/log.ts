// Logger de los servicios: JSON con pino y sin secretos (ESTANDARES §5).
import { format } from "node:util";
import pino, { type DestinationStream, type Level, type Logger } from "pino";

export type LogLevel = Level | "silent";

const CENSOR = "[oculto]";

// Claves que nunca se registran, a cualquier profundidad (comparadas en minúsculas).
const SECRET_KEYS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "password",
  "newpassword",
  "currentpassword",
  "token",
  "accesstoken",
  "refreshtoken",
  "apikey",
  "secret",
  "better_auth_secret",
  "resend_api_key",
  "database_url",
  // Cabeceras ya serializadas de un ServerResponse de Node (incluye Set-Cookie).
  "_header",
]);
// Cuerpos de comentario: toda clave `body`, esté donde esté (un comentario suelto, en lista o anidado).
const BODY_KEY = "body";

// Valores con forma de credencial aunque vayan en una clave cualquiera o en el mensaje.
const SECRET_PATTERNS = [/foco_pat_[A-Za-z0-9_-]{20,}/g, /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi];
// Parámetros de URL que llevan credenciales (enlaces de verificación, recuperación, OAuth).
const SECRET_QUERY =
  /([?&](?:token|code|key|apikey|api_key|password|secret|signature|sig|otp|access_token)=)[^&\s"'#]+/gi;

// Rutas de Better Auth que llevan el token en el propio camino (`/reset-password/<token>`).
const SECRET_PATH = /(\/(?:reset-password|verify-email|magic-link)\/)[^/?#\s"']+/gi;

// Cabeceras de cookies escritas en un texto (`Cookie: …`, `Set-Cookie: …`): todo el valor, hasta el
// fin de línea.
const COOKIE_HEADER = /(\b(?:set-)?cookie\s*:\s*)[^\r\n]*/gi;

const scrubText = (value: string): string =>
  SECRET_PATTERNS.reduce(
    (acc, pattern) => acc.replace(pattern, CENSOR),
    value
      .replace(SECRET_QUERY, `$1${CENSOR}`)
      .replace(SECRET_PATH, `$1${CENSOR}`)
      .replace(COOKIE_HEADER, `$1${CENSOR}`),
  );

// Un Error limpio sigue siendo un Error, para que pino lo serialice como tal.
// Conserva `code` y `cause` (limpios), que hacen falta para diagnosticar.
function scrubError(error: Error, seen: WeakSet<object>): Error {
  const clean: Error & { code?: unknown } = new Error(scrubText(error.message));
  clean.name = error.name;
  if (error.stack !== undefined) clean.stack = scrubText(error.stack);
  const { code } = error as { code?: unknown };
  if (typeof code === "string" || typeof code === "number") clean.code = code;
  if (error.cause !== undefined) clean.cause = scrub(error.cause, seen);
  return clean;
}

const isSecretKey = (key: string): boolean => {
  const lower = key.toLowerCase();
  return SECRET_KEYS.has(lower) || lower === BODY_KEY;
};

// `seen` guarda solo el camino actual: un objeto compartido por dos campos no es un ciclo.
function scrub(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === "string") return scrubText(value);
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[circular]";
  seen.add(value);
  try {
    if (value instanceof Error) return scrubError(value, seen);
    if (Array.isArray(value)) {
      // Cabeceras en lista: pares `[nombre, valor]` (`Array.from(request.headers)`) o planas,
      // nombre y valor alternados (`req.rawHeaders`). Tras un nombre secreto, el valor se oculta.
      return value.map((item, index) => {
        const previous: unknown = value[index - 1];
        return typeof previous === "string" && isSecretKey(previous) ? CENSOR : scrub(item, seen);
      });
    }
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = isSecretKey(key) ? CENSOR : scrub(item, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

export interface LoggerOptions {
  service: string;
  level?: LogLevel;
}

export function createLogger(options: LoggerOptions, destination?: DestinationStream): Logger {
  const config: pino.LoggerOptions = {
    level: options.level ?? "info",
    base: { service: options.service },
    // Primera línea: rutas conocidas. La segunda (formatters.log y hooks) cubre cualquier profundidad.
    redact: {
      paths: [
        "req.headers.cookie",
        "req.headers.authorization",
        "res.headers['set-cookie']",
        "headers.cookie",
        "headers.authorization",
      ],
      censor: CENSOR,
    },
    formatters: {
      log: (object) => scrub(object) as Record<string, unknown>,
    },
    hooks: {
      // Antes de que pino arme el mensaje: limpia cada argumento (incluido el err.message que copia a
      // msg) y, si hay interpolación, arma el mensaje aquí y lo limpia entero: `"Bearer %s", token`
      // no casa con ningún patrón por partes, pero sí ya unido.
      logMethod(args, method) {
        const clean = args.map((arg) => scrub(arg));
        const msgAt = typeof clean[0] === "string" ? 0 : typeof clean[1] === "string" ? 1 : -1;
        if (msgAt === -1 || clean.length <= msgAt + 1) {
          method.apply(this, clean as Parameters<typeof method>);
          return;
        }
        // El formato va sin limpiar (limpiarlo podría borrar un `%s`); el resultado sí se limpia.
        const template = args[msgAt] as string;
        const message = scrubText(format(template, ...clean.slice(msgAt + 1)));
        method.apply(this, [...clean.slice(0, msgAt), message] as unknown as Parameters<
          typeof method
        >);
      },
    },
  };
  return harden(destination === undefined ? pino(config) : pino(config, destination));
}

// Los campos de logger.child() y setBindings() no pasan por formatters.log: se limpian al recibirlos,
// también en los hijos de los hijos.
function harden(logger: Logger): Logger {
  const child = logger.child.bind(logger);
  const setBindings = logger.setBindings.bind(logger);
  const hardenedChild = (bindings: pino.Bindings, options?: pino.ChildLoggerOptions): Logger => {
    const clean = scrub(bindings) as pino.Bindings;
    return harden((options === undefined ? child(clean) : child(clean, options)) as Logger);
  };
  logger.child = hardenedChild as unknown as Logger["child"];
  logger.setBindings = (bindings) => setBindings(scrub(bindings) as pino.Bindings);
  return logger;
}
