// Variables de entorno de los servicios (lista única: README, «Variables de entorno»).
// Se validan al arrancar; si algo falta o no vale, el proceso nombra la variable y no sigue.
import { z } from "zod";

export type Service = "web" | "worker" | "migrate";

export const FOCO_ENVS = ["development", "test", "production"] as const;
export type FocoEnv = (typeof FOCO_ENVS)[number];

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

// Una cadena vacía cuenta como ausente: así `VAR=` en un .env no pasa por un valor válido.
const present = (value: unknown): unknown =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

// Cada variable pasa primero por `present`; opcionales y valores por defecto van dentro, después.
const fromEnv = <T extends z.ZodType>(schema: T) => z.preprocess(present, schema);
const str = (max: number) => z.string().trim().max(max);
const url = (protocols: RegExp) => z.url({ protocol: protocols }).max(2048);
// URL con host (descarta formas opacas como `postgres:mydb`).
const hostUrl = (protocols: RegExp) =>
  url(protocols).refine((value) => URL.canParse(value) && new URL(value).hostname !== "", {
    message: "necesita host",
  });
// Ruta del mismo origen (`/ws`) o URL absoluta ws/wss con host, comprobada entera.
const isWsUrl = (value: string): boolean => {
  if (!/^wss?:\/\//.test(value) || !URL.canParse(value)) return false;
  const parsed = new URL(value);
  // El constructor WebSocket del navegador rechaza los fragmentos.
  return (
    (parsed.protocol === "ws:" || parsed.protocol === "wss:") &&
    parsed.hostname !== "" &&
    !value.includes("#")
  );
};
// Ruta del mismo origen: sin barras invertidas, espacios ni controles (el navegador los normaliza
// y `/\otro.com` o `/\t/otro.com` acabarían en otro host) y que resuelva al mismo origen.
const isSameOriginPath = (value: string): boolean => {
  if (!/^\/(?!\/)[^\\\s#]*$/.test(value)) return false;
  if ([...value].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f)) {
    return false;
  }
  const base = "http://foco.invalid";
  return URL.canParse(value, base) && new URL(value, base).origin === base;
};
const wsEndpoint = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => isSameOriginPath(value) || isWsUrl(value), {
    message: "ruta que empieza por / o URL ws:// o wss:// válida",
  });

/** Valor de BETTER_AUTH_SECRET en .env.example: público, así que nunca vale en producción. */
export const DEV_AUTH_SECRET = "desarrollo-no-usar-en-produccion-0000000000";
const port = (fallback: number) => z.coerce.number().int().min(1).max(65_535).default(fallback);

const emailList = fromEnv(
  z
    .string()
    .max(10_000)
    .transform((value) =>
      value
        .split(",")
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item !== ""),
    )
    .pipe(z.array(z.email()).min(1).max(500)),
);

/** Un origen http(s): se exige sin ruta y se devuelve en forma canónica (sin barra final). */
const originUrl = () =>
  hostUrl(/^https?$/)
    .refine(
      (value) => {
        if (!URL.canParse(value)) return false;
        const parsed = new URL(value);
        return parsed.pathname === "/" && parsed.search === "" && parsed.hash === "";
      },
      { message: "solo esquema, host y puerto, sin ruta" },
    )
    .transform((value) => (URL.canParse(value) ? new URL(value).origin : value));

const shared = {
  DATABASE_URL: fromEnv(hostUrl(/^postgres(ql)?$/)),
};

const app = {
  ...shared,
  // Es el origen permitido de la web: se exige y se devuelve en forma canónica (sin ruta ni barra).
  APP_URL: fromEnv(originUrl()),
  BETTER_AUTH_SECRET: fromEnv(str(512).min(32, "mínimo 32 caracteres")),
  // Dirección de envío: `correo@dominio` o `Nombre <correo@dominio>`.
  EMAIL_FROM: fromEnv(
    str(320).refine(
      (value) => z.email().safeParse(/^[^<>]*<([^<>]+)>$/.exec(value)?.[1] ?? value).success,
      { message: "correo@dominio o Nombre <correo@dominio>" },
    ),
  ),
  RESEND_API_KEY: fromEnv(str(512).optional()),
  ATTACHMENTS_DIR: fromEnv(str(1024).default("/data/attachments")),
  LOG_LEVEL: fromEnv(z.enum(LOG_LEVELS).default("info")),
  SENTRY_DSN: fromEnv(url(/^https?$/).optional()),
};

const schemas = {
  web: z.object({
    ...app,
    FOCO_SIGNUP_EMAILS: emailList,
    WS_PUBLIC_URL: fromEnv(wsEndpoint.default("/ws")),
    // URL interna del worker para la salud agregada (`/api/health`); en Coolify, http://worker:3001.
    WORKER_URL: fromEnv(originUrl().default("http://localhost:3001")),
    ATTACHMENTS_QUOTA_MB: fromEnv(z.coerce.number().int().min(1).max(1_048_576).default(2048)),
  }),
  worker: z.object({
    ...app,
    WORKER_PORT: fromEnv(port(3001)),
    // Se compara con el pathname de la petición: sin query, fragmento, espacios ni barras invertidas.
    WS_PATH: fromEnv(
      str(256)
        .regex(/^\/[^\s?#\\]*$/, "ruta que empieza por /, sin ?, # ni espacios")
        .refine(
          // `//x` se lee como un host: sin comprobar antes, `new URL` lanzaría fuera de Zod.
          (value) =>
            URL.canParse(value, "http://foco.invalid") &&
            !value.startsWith("//") &&
            new URL(value, "http://foco.invalid").pathname === value,
          {
            message: "ruta canónica (sin . ni .., tal como la normaliza el navegador)",
          },
        )
        .default("/ws"),
    ),
  }),
  migrate: z.object({
    ...shared,
    LOG_LEVEL: fromEnv(z.enum(LOG_LEVELS).default("info")),
  }),
};

type Schemas = typeof schemas;
/** `migrate` no lee FOCO_ENV: en la tabla del README es solo de web y worker. */
export type Env<S extends Service> = S extends "migrate"
  ? z.infer<Schemas[S]>
  : z.infer<Schemas[S]> & { FOCO_ENV: FocoEnv };

/** Error de configuración: su mensaje nombra cada variable, nunca su valor. */
export class EnvError extends Error {
  override readonly name = "EnvError";
  constructor(readonly problems: readonly string[]) {
    super(`Variables de entorno no válidas:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  }
}

/** FOCO_ENV efectivo (TRD D30): si falta, `production` con NODE_ENV=production; si no, `development`. */
export function resolveFocoEnv(source: Record<string, string | undefined>): FocoEnv | undefined {
  const explicit = present(source["FOCO_ENV"]);
  if (explicit === undefined) {
    return present(source["NODE_ENV"]) === "production" ? "production" : "development";
  }
  return (FOCO_ENVS as readonly unknown[]).includes(explicit) ? (explicit as FocoEnv) : undefined;
}

export function loadEnv<S extends Service>(
  service: S,
  source: Record<string, string | undefined> = process.env,
): Env<S> {
  const problems: string[] = [];
  const usesFocoEnv = service !== "migrate";
  const focoEnv = usesFocoEnv ? resolveFocoEnv(source) : undefined;
  if (usesFocoEnv && focoEnv === undefined) {
    problems.push(`FOCO_ENV: debe ser ${FOCO_ENVS.join(", ")}`);
  }

  const result = schemas[service].safeParse(source);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const name = String(issue.path[0] ?? "?");
      // Los issues de Zod no llevan el valor recibido: así ningún secreto acaba en el mensaje.
      const missing = present(source[name]) === undefined;
      problems.push(missing ? `${name}: falta` : `${name}: ${issue.message}`);
    }
  }
  if (
    service !== "migrate" &&
    focoEnv === "production" &&
    present(source["RESEND_API_KEY"]) === undefined
  ) {
    problems.push("RESEND_API_KEY: falta (obligatoria en producción)");
  }
  // Se compara el valor ya recortado, el mismo que usará el servicio.
  const authSecret = result.success
    ? (result.data as { BETTER_AUTH_SECRET?: string }).BETTER_AUTH_SECRET
    : undefined;
  if (service !== "migrate" && focoEnv === "production" && authSecret === DEV_AUTH_SECRET) {
    problems.push("BETTER_AUTH_SECRET: es el valor público de .env.example; genera uno propio");
  }

  if (problems.length > 0 || !result.success || (usesFocoEnv && focoEnv === undefined)) {
    throw new EnvError(problems);
  }
  return (usesFocoEnv ? { ...result.data, FOCO_ENV: focoEnv } : result.data) as Env<S>;
}

/** Para el arranque de un servicio: si la configuración no vale, lo dice y sale con 1. */
export function loadEnvOrExit<S extends Service>(service: S): Env<S> {
  try {
    return loadEnv(service);
  } catch (error) {
    if (error instanceof EnvError) {
      console.error(`[${service}] ${error.message}`);
      process.exit(1);
    }
    throw error;
  }
}
