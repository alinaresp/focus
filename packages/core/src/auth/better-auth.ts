// Instancia de Better Auth (TRD §9). Abre por HTTP solo cuenta y sesión (ninguna ruta del plugin
// `organization`; el workspace activo lo cambia `setActiveWorkspace`, D38);
// toda mutación de workspaces, miembros e invitaciones es un caso de uso de `core` que escribe en
// las tablas del plugin y emite su evento (D21). Aquí solo hay identidad: registro limitado,
// verificación obligatoria, política de contraseñas y límites de tasa.
import { hasControlOrDirection } from "../schemas/text";
import {
  betterAuth,
  getCurrentAdapter,
  type BetterAuthOptions,
  type BetterAuthPlugin,
  type DBAdapter,
} from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { expireCookie, setSessionCookie } from "better-auth/cookies";
import { organization } from "better-auth/plugins";
import type { Logger } from "pino";
import { RateLimiterMemory, RateLimiterRes } from "rate-limiter-flexible";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { and, eq, isNull, sql } from "drizzle-orm";
import { schema, type Db } from "../db/client";
import { account, session } from "../db/schema/auth";
import { errorDiagnostics } from "../error-diagnostics";
import {
  accountHandle,
  invitationReturnPath,
  SIGNUP_PROOF_HEADER,
  SIGNUP_PROOF_PATTERN,
} from "../schemas/account";
import { createIpLimits } from "./ip-limits";
import { checkPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./password-policy";
import {
  accountAdditionalFields,
  organizationSchema,
  sessionAdditionalFields,
  userAdditionalFields,
} from "./schema-options";

/** Emails de cuenta. Las plantillas y el envío llegan en F0-T10; aquí solo se piden. */
export interface AccountMailer {
  verifyEmail(message: { to: string; name: string; url: string }): Promise<void>;
  resetPassword(message: { to: string; name: string; url: string }): Promise<void>;
}

export interface AuthDeps {
  db: Db;
  /** BETTER_AUTH_SECRET. */
  secret: string;
  /** APP_URL: origen de la web, único origen de confianza. */
  appUrl: string;
  /** FOCO_SIGNUP_EMAILS, ya en minúsculas. */
  signupEmails: readonly string[];
  mailer: AccountMailer;
  log: Logger;
  /** Solo tests: pausas en puntos de carrera. `beforeSessionCreate`, al crear una sesión,
   * después de comprobar la contraseña y antes de escribir la fila. */
  testHooks?: {
    beforeSessionCreate?: () => Promise<void>;
    /** Tras escribir la contraseña de un restablecimiento y antes de abrir su sesión. */
    beforeResetSignIn?: () => Promise<void>;
    /** En el alta, comprobado ya que el email no existe y antes de insertar la cuenta. */
    beforeUserCreate?: () => Promise<void>;
  };
}

export const AUTH_BASE_PATH = "/api/auth";

/**
 * Página de la web a la que lleva el enlace de verificación. Muestra "Confirmar mi email" y, al
 * pulsarlo, llama a `${AUTH_BASE_PATH}/verify-email?token=…` desde el navegador (con sus cookies).
 */
export const VERIFY_PAGE_PATH = "/verificar";
export const VERIFY_RETURN_PARAM = "volver";
export const verifyPageUrl = (appUrl: string, token: string, returnPath: string | null = null) =>
  `${appUrl}${VERIFY_PAGE_PATH}?token=${encodeURIComponent(token)}` +
  (returnPath === null ? "" : `&${VERIFY_RETURN_PARAM}=${encodeURIComponent(returnPath)}`);

/** `callbackURL` del alta o del reenvío, que Better Auth deja en la URL que construye: solo pasa
 * si es la página de una invitación (`invitationReturnPath`). */
function invitationReturnOf(url: string): string | null {
  try {
    return invitationReturnPath(new URL(url).searchParams.get("callbackURL"));
  } catch {
    return null;
  }
}

/** Página de la web donde se elige la contraseña nueva (FLUJO §1): el enlace del email va ahí, no a
 * la API, y la página envía el token con la contraseña. */
export const RESET_PAGE_PATH = "/recuperar";
export const resetPageUrl = (appUrl: string, token: string) =>
  `${appUrl}${RESET_PAGE_PATH}?token=${encodeURIComponent(token)}`;

/** Rutas del plugin `organization` abiertas por HTTP: ninguna. El workspace activo lo cambia
 * `setActiveWorkspace` de `core` (D38), por tRPC. */
export const ORGANIZATION_OPEN_ROUTES = [] as const;

/** Límites de tasa por IP (limitador de Better Auth) y por email (inicio de sesión), D19. */
export const RATE_LIMITS = {
  /** Intentos de inicio de sesión o de registro por IP y minuto. */
  credentialsPerIp: { window: 60, max: 10 },
  /** Reenvíos de verificación y peticiones de recuperación por IP y minuto (FLUJO §1). */
  emailsPerIp: { window: 60, max: 1 },
  /** Resto de `/api/auth/*` por IP y minuto. */
  defaultPerIp: { window: 60, max: 100 },
  /** Intentos de inicio de sesión por email cada 15 minutos, vengan de la IP que vengan. */
  signInPerEmail: { points: 10, durationSeconds: 15 * 60 },
  /** Emails de verificación por cuenta y minuto, los pida el registro, la entrada o el reenvío. */
  verificationEmailsPerEmail: { points: 1, durationSeconds: 60 },
  /** Consultas de disponibilidad de handle por IP y minuto (se consulta mientras se escribe). */
  handleChecksPerIp: { window: 60, max: 30 },
} as const;

/** Consulta sin sesión de si un handle está libre, para el registro (FLUJO §1, TRD D36). */
export const HANDLE_AVAILABLE_PATH = "/handle-available";

// `handle` y `timezone` llegan en el cuerpo del registro (FLUJO §1); la forma del handle es la de
// CONTEXT y la de la restricción `user_handle_format`, compartida con los formularios de la web.
const handleSchema = accountHandle;
// Solo nombres IANA (`Europe/Madrid`, `UTC`, también alias como `Asia/Calcutta`): un desfase fijo
// (`+01:00`) no sigue el horario de verano y descuadraría "hoy" medio año.
const isTimeZone = (value: string): boolean => {
  if (!/^[A-Za-z][A-Za-z0-9_]*(?:\/[A-Za-z0-9_+-]+)*$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

/** Mensaje de Better Auth apto para el log: sin URLs (llevan tokens), emails ni cadenas largas. */
export function sanitizeAuthLog(message: string): string {
  return message
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "<url>")
    .replace(/\S+@\S+/g, "<email>")
    .replace(/[A-Za-z0-9_-]{20,}/g, "<token>");
}

/** Ruta HTTP de cada endpoint del plugin, según la versión instalada. */
export function organizationRoutes(plugin: { endpoints: Record<string, unknown> }): string[] {
  return Object.values(plugin.endpoints)
    .map((endpoint) => (endpoint as { path?: unknown }).path)
    .filter((path): path is string => typeof path === "string")
    .toSorted();
}

const reject = (
  status: "BAD_REQUEST" | "NOT_FOUND" | "TOO_MANY_REQUESTS",
  code: string,
  message: string,
) => new APIError(status, { code, message });

type AuthContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];
type FreshSession = NonNullable<Awaited<ReturnType<typeof getSessionFromCtx>>> | undefined;

/**
 * `/list-sessions` sin el token de cada sesión (auth.list-sessions-without-tokens): con él, un
 * script en la página (un XSS) se llevaría también las sesiones de los otros dispositivos, aunque
 * la cookie sea `httpOnly`. Foco no revoca sesiones por token desde la web.
 */
function withoutSessionTokens(returned: unknown): Response | undefined {
  if (!Array.isArray(returned)) return undefined;
  const sessions = returned.map((session: unknown) => {
    if (typeof session !== "object" || session === null) return session;
    const { token: _token, ...rest } = session as Record<string, unknown>;
    return rest;
  });
  return new Response(JSON.stringify(sessions), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

/** Rutas de Better Auth que cambian la cuenta o la sesión: exigen la sesión vigente en la base. */
const FRESH_SESSION_ROUTES = new Set([
  "/update-user",
  "/change-password",
  "/change-email",
  "/delete-user",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/link-social",
  "/unlink-account",
  "/list-sessions",
  "/list-accounts",
]);

/**
 * Quita el borrado de la cookie de sesión que Better Auth añade al leer una que ya no vale. Esa
 * lectura pudo salir antes de cambiar la contraseña, desde otra pestaña o el tiempo real, y contestar
 * después: borraría la cookie nueva y dejaría fuera a quien la cambió. Una cookie que ya no vale no
 * abre nada, porque su sesión no está en la base; solo cerrar la sesión la borra.
 */
function keepSessionCookie(headers: Headers | undefined, name: string): void {
  const cookies = headers?.getSetCookie() ?? [];
  const kept = cookies.filter((cookie) => !cookie.startsWith(`${name}=;`));
  if (headers === undefined || kept.length === cookies.length) return;
  headers.delete("set-cookie");
  for (const cookie of kept) headers.append("set-cookie", cookie);
}

/**
 * Prueba del alta (D31): un valor aleatorio en una cookie por email del navegador que pidió el
 * alta. Solo el alta que crea la cuenta guarda su hash, en la credencial
 * (`account.signup_proof_hash`); las simuladas no guardan nada. Ambas dejan la misma cookie, con
 * la prueba que elige `signupProofOf`.
 */
const SIGNUP_COOKIE_PREFIX = "foco_signup_";
export const signupCookieName = (email: string) =>
  SIGNUP_COOKIE_PREFIX +
  createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 16);
const newProof = () => randomBytes(32).toString("base64url");
const hashProof = (proof: string) => createHash("sha256").update(proof).digest("base64url");
/** Prueba de cada petición de alta, elegida antes de crear nada: la guarda el alta real y la pone
 * en la cookie el hook `after`, sea real o simulada. */
const proofByRequest = new WeakMap<object, string>();

/**
 * La prueba de un alta: la que el navegador ya tenga para ese email (un alta anterior; así la real
 * y la simulada dejan la misma cookie, fila 36), si no la que propone el formulario (la misma en
 * cada envío, para que dos respuestas solapadas no se pisen, fila 34), y si no una nueva. Un valor
 * con otro formato no se usa.
 */
function signupProofOf(request: Request, email: string): string {
  const valid = (value: string | null | undefined) =>
    value !== null && value !== undefined && SIGNUP_PROOF_PATTERN.test(value) ? value : undefined;
  return (
    valid(cookieFrom(request, signupCookieName(email))) ??
    valid(request.headers.get(SIGNUP_PROOF_HEADER)) ??
    newProof()
  );
}
/** Inicio (reloj de la base) de cada inicio de sesión, para la sesión que abra (`authenticatedAt`). */
const authenticatedAtByRequest = new WeakMap<object, Date>();
/** Cuenta cuyo token de recuperación trae la petición, leída antes de que Better Auth lo consuma. */
const resetUserByRequest = new WeakMap<object, string>();
/** Hash de la contraseña que escribió la petición (hook de `account`): ata la sesión a ese cambio. */
const writtenPasswordByRequest = new WeakMap<object, string>();

/** Lo que escribe un restablecimiento en `password_changed_at`: el trigger pone la hora de verdad y
 * revoca además los tokens personales (migración 0016, DP-21). `Date` por el adaptador. */
const PASSWORD_RESET_MARK = new Date(0);

/** `password_changed_at` leído al comprobar la contraseña actual en `change-password`. */
const passwordChangedAtByRequest = new WeakMap<object, Date>();

function cookieFrom(request: Request | undefined, name: string): string | undefined {
  const header = request?.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}

const identityOf = (account: { email: string } & Record<string, unknown>) => ({
  email: account.email,
  handle: typeof account["handle"] === "string" ? account["handle"] : undefined,
});

/** Longitudes máximas de lo que va en la cookie de sesión cacheada (y en la base). */
const PROFILE_LIMITS = { name: 100, image: 2048 } as const;

/** Avatar: solo una URL `https:` en ASCII imprimible, que JSON no escapa (la cookie cacheada no
 * crece más allá de su longitud) y sin credenciales. */
function isAvatarUrl(value: string): boolean {
  if (!/^[\x21-\x7e]+$/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

/** Handle, zona horaria, nombre e imagen del cuerpo, al registrarse o al editar la cuenta. */
function checkProfile(body: Record<string, unknown>, required: boolean) {
  const reject400 = (field: string) =>
    reject("BAD_REQUEST", `INVALID_${field.toUpperCase()}`, `Invalid ${field}`);
  // El nombre nunca se borra: `null` llegaría a la base como error.
  if ("name" in body && body["name"] === null) throw reject400("name");
  for (const [field, max] of Object.entries(PROFILE_LIMITS)) {
    const value = body[field];
    if (value === undefined || value === null) continue;
    if (
      typeof value !== "string" ||
      [...value].length > max ||
      (field === "name" && (value.trim() === "" || hasControlOrDirection(value))) ||
      (field === "image" && !isAvatarUrl(value))
    ) {
      throw reject400(field);
    }
  }
  if ((required || "handle" in body) && !handleSchema.safeParse(body["handle"]).success) {
    throw reject("BAD_REQUEST", "INVALID_HANDLE", "Invalid handle");
  }
  const timezone = body["timezone"];
  if (
    (required || "timezone" in body) &&
    timezone !== undefined &&
    (typeof timezone !== "string" || !isTimeZone(timezone))
  ) {
    throw reject("BAD_REQUEST", "INVALID_TIMEZONE", "Invalid timezone");
  }
}

/**
 * `GET /api/auth/handle-available?handle=…` → `{ available }`. Solo dice lo que ya diría el alta
 * (un handle ocupado es 400 exista o no el email): ningún dato de la cuenta. Va en Better Auth
 * para usar su limitador por IP, el mismo de las demás rutas sin sesión (D36).
 */
function handleAvailability() {
  return {
    id: "foco-handle-availability",
    endpoints: {
      handleAvailable: createAuthEndpoint(
        HANDLE_AVAILABLE_PATH,
        { method: "GET", query: z.object({ handle: handleSchema }) },
        async (ctx) => {
          const taken = await ctx.context.adapter.findOne<{ id: string }>({
            model: "user",
            where: [{ field: "handle", value: ctx.query.handle }],
            select: ["id"],
          });
          return ctx.json({ available: taken === null });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}

export function createAuth(deps: AuthDeps) {
  const signupEmails = new Set(deps.signupEmails.map((email) => email.toLowerCase()));
  const signInPerEmail = new RateLimiterMemory({
    points: RATE_LIMITS.signInPerEmail.points,
    duration: RATE_LIMITS.signInPerEmail.durationSeconds,
  });
  const verificationPerEmail = new RateLimiterMemory({
    points: RATE_LIMITS.verificationEmailsPerEmail.points,
    duration: RATE_LIMITS.verificationEmailsPerEmail.durationSeconds,
  });

  /** Envía el enlace de verificación salvo que ya se haya enviado uno en el último minuto. */
  /**
   * Envía el enlace de verificación salvo que ya se haya enviado uno en el último minuto. No se
   * espera ni falla: el reenvío anónimo respondería distinto según exista la cuenta.
   */
  async function sendVerification(message: { to: string; name: string; url: string }) {
    const deliver = async () => {
      try {
        await verificationPerEmail.consume(message.to.toLowerCase());
      } catch (error) {
        if (!(error instanceof RateLimiterRes)) throw error;
        deps.log.debug({ source: "better-auth" }, "reenvío de verificación omitido por el límite");
        return;
      }
      await deps.mailer.verifyEmail(message);
    };
    void deliver().catch((error: unknown) =>
      deps.log.error(
        { source: "better-auth", errors: errorDiagnostics(error, { messages: false }) },
        "envío de verificación fallido",
      ),
    );
  }

  /**
   * Reloj de la base (`clock_timestamp()`), el mismo que usan los triggers de contraseña, en
   * milisegundos: `floor` para un instante que no puede ser posterior al real (inicio de sesión) y
   * `ceil` para uno que no puede ser anterior.
   */
  async function databaseNow(round: "floor" | "ceil" = "floor"): Promise<Date> {
    const result = (await deps.db.execute(
      sql`SELECT (extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text AS micros`,
    )) as unknown as { rows: [{ micros: string }] };
    const micros = BigInt(result.rows[0].micros);
    const millis = micros / 1000n + (round === "ceil" && micros % 1000n !== 0n ? 1n : 0n);
    return new Date(Number(millis));
  }

  /** Dueño del token de recuperación del cuerpo o de la URL (la misma elección que Better Auth). */
  async function resetOwner(
    ctx: AuthContext,
    body: Record<string, unknown>,
  ): Promise<string | null> {
    const query = (ctx.query ?? {}) as Record<string, unknown>;
    const token = body["token"] || query["token"];
    if (typeof token !== "string") return null;
    const found = await ctx.context.internalAdapter.findVerificationValue(
      `reset-password:${token}`,
    );
    return found === null ? null : found.value;
  }

  /** Acuse del alta, igual para la real y la simulada: `{ status: true }` y la cookie con la prueba
   * de la petición (`signupProofOf`). */
  function ackSignUp(ctx: AuthContext, email: unknown) {
    const proof = ctx.request && proofByRequest.get(ctx.request);
    if (typeof email === "string" && proof !== undefined) {
      ctx.setCookie(signupCookieName(email), proof, {
        httpOnly: true,
        sameSite: "lax",
        secure: deps.appUrl.startsWith("https:"),
        path: AUTH_BASE_PATH,
        maxAge: 24 * 60 * 60,
      });
    }
    return ctx.json({ status: true });
  }

  /**
   * Tras fijar la contraseña nueva se entra (FLUJO §1): Better Auth ya cerró las demás sesiones y
   * aquí se abre una para quien restableció. Solo con el email verificado: recuperar la contraseña
   * no sustituye a la verificación (sin ella, entrar sigue respondiendo 403).
   */
  async function signInAfterReset(ctx: AuthContext) {
    if (ctx.context.returned instanceof Error || ctx.request === undefined) return;
    // `superseded`: otro cambio llegó antes que la sesión de este; la contraseña recién elegida ya
    // no es la vigente y hay que pedir otro enlace.
    const done = (signedIn: boolean, superseded = false) =>
      ctx.json({ status: true, signedIn, ...(superseded ? { superseded: true } : {}) });
    const userId = resetUserByRequest.get(ctx.request);
    const written = writtenPasswordByRequest.get(ctx.request);
    if (userId === undefined || written === undefined) return done(false);
    await deps.testHooks?.beforeResetSignIn?.();
    // La contraseña ya cambió y el enlace se consumió: desde aquí ningún fallo hace parecer fallido
    // el restablecimiento; como mucho, no se entra.
    try {
      const owner = await ctx.context.internalAdapter.findUserById(userId);
      if (owner === null || !owner.emailVerified) return done(false);
      // Nace con el reloj de la base redondeado al milisegundo siguiente: nunca antes del cambio
      // (un `Date` pierde los microsegundos de `password_changed_at`).
      authenticatedAtByRequest.set(ctx.request, await databaseNow("ceil"));
      const created = await ctx.context.internalAdapter.createSession(userId);
      // Y se ata a ESTE cambio: toma su `password_changed_at` solo si la contraseña sigue siendo la
      // que escribió esta petición. FOR SHARE espera a un cambio en curso y relee su resultado. Si
      // otro restablecimiento llegó antes, no hay fila y la sesión se borra; si llega después, su
      // trigger la borra (`authenticated_at <= password_changed_at`).
      //
      // Bloqueos: aquí credencial → sesión; un restablecimiento de Better Auth, sesiones →
      // credencial. Para que dos solapados no se interbloqueen, este paso siempre cede: espera como
      // mucho 100 ms (menos que el `deadlock_timeout` de 1 s), y si no puede, renuncia a la sesión.
      let bound: boolean;
      try {
        bound = await deps.db.transaction(async (tx) => {
          await tx.execute(sql`SET LOCAL lock_timeout = '100ms'`);
          const result = (await tx.execute(sql`
            WITH credential AS (
              SELECT password_changed_at FROM account
              WHERE user_id = ${userId} AND provider_id = 'credential' AND password = ${written}
              FOR SHARE
            )
            UPDATE session SET authenticated_at = credential.password_changed_at
            FROM credential WHERE session.id = ${created.id}
            RETURNING session.id
          `)) as unknown as { rows: unknown[] };
          return result.rows.length > 0;
        });
      } catch (error) {
        await deps.db.delete(session).where(eq(session.id, created.id));
        throw error;
      }
      if (!bound) {
        await deps.db.delete(session).where(eq(session.id, created.id));
        // O la sesión recién creada ya no está (otra la cerró): la contraseña puede seguir valiendo.
        return done(false, !(await stillCurrent(userId, written)));
      }
      await setSessionCookie(ctx, { session: created, user: owner });
      // Sin cookie cacheada: si un cambio posterior la cierra ya, la siguiente lectura va a la base.
      expireCookie(ctx, ctx.context.authCookies.sessionData);
      return done(true);
    } catch (error) {
      deps.log.debug(
        { source: "better-auth", errors: errorDiagnostics(error, { messages: false }) },
        "sin sesión tras restablecer",
      );
      // Sin sesión. Si además otro cambio pisó esta contraseña (el trigger pudo rechazar la sesión
      // por eso), hay que decirlo: la recién elegida ya no vale.
      return done(false, !(await stillCurrent(userId, written)));
    }
  }

  /** ¿Sigue siendo `written` la contraseña de la cuenta? Ante la duda, sí (no se afirma nada). */
  async function stillCurrent(userId: string, written: string): Promise<boolean> {
    try {
      const [credential] = await deps.db
        .select({ password: account.password })
        .from(account)
        .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
        .limit(1);
      return credential === undefined || credential.password === written;
    } catch {
      return true;
    }
  }

  /** Handle y email de la cuenta cuya contraseña se cambia: de la sesión o del token de reset. */
  async function identityFor(ctx: AuthContext, body: Record<string, unknown>, fresh: FreshSession) {
    if (ctx.path === "/change-password") return fresh === undefined ? {} : identityOf(fresh.user);
    // La misma elección que hace Better Auth al restablecer: el del cuerpo o, si falta, el de la URL.
    const query = (ctx.query ?? {}) as Record<string, unknown>;
    const token = body["token"] || query["token"];
    if (typeof token !== "string") return {};
    const found = await ctx.context.internalAdapter.findVerificationValue(
      `reset-password:${token}`,
    );
    if (found === null) return {};
    const owner = await ctx.context.internalAdapter.findUserById(found.value);
    return owner === null ? {} : identityOf(owner);
  }

  /**
   * ¿Puede registrarse este email? Lista permitida o invitación pendiente y vigente. La consulta va
   * por el adaptador de la transacción en curso de Better Auth (`getCurrentAdapter`): con PGlite,
   * otra conexión esperaría a que esa transacción acabe y nunca acabaría.
   */
  async function maySignUp(email: string, fallback: DBAdapter): Promise<boolean> {
    const normalized = email.toLowerCase();
    if (signupEmails.has(normalized)) return true;
    const adapter = await getCurrentAdapter(fallback);
    const pending = await adapter.findOne<{ id: string }>({
      model: "invitation",
      where: [
        // `invitation_email_lowercase` garantiza que el email se guarda en minúsculas.
        { field: "email", value: normalized },
        { field: "status", value: "pending" },
        // Frontera con la librería: el adaptador compara con un `Date`.
        { field: "expiresAt", operator: "gt", value: new Date() },
      ],
      select: ["id"],
    });
    return pending !== null;
  }

  /** Un handle ocupado se rechaza igual exista o no el email: si no, el alta lo delataría. */
  async function checkHandleFree(ctx: AuthContext, body: Record<string, unknown>) {
    const taken = await ctx.context.adapter.findOne<{ id: string }>({
      model: "user",
      where: [{ field: "handle", value: String(body["handle"]) }],
      select: ["id"],
    });
    if (taken !== null) throw reject("BAD_REQUEST", "HANDLE_TAKEN", "Handle taken");
  }

  const orgPlugin = organization({
    creatorRole: "owner",
    schema: organizationSchema,
    // Los workspaces los crea `workspaces.create` de `core`, que comprueba la lista (TRD §9).
    allowUserToCreateOrganization: false,
  });
  const open = new Set<string>(ORGANIZATION_OPEN_ROUTES);
  const closedOrganizationRoutes = organizationRoutes(orgPlugin).filter((path) => !open.has(path));

  const options = {
    appName: "Foco",
    baseURL: deps.appUrl,
    basePath: AUTH_BASE_PATH,
    secret: deps.secret,
    trustedOrigins: [deps.appUrl],
    telemetry: { enabled: false },
    database: drizzleAdapter(deps.db, { provider: "pg", schema, transaction: true }),
    advanced: {
      database: { generateId: "uuid" },
      // Los emails no se esperan: si el alta o la recuperación esperaran al envío solo cuando la
      // cuenta existe, el tiempo de respuesta la delataría. Better Auth registra el fallo.
      backgroundTasks: { handler: (task) => void task },
    },
    user: { additionalFields: userAdditionalFields },
    account: { additionalFields: accountAdditionalFields },
    session: {
      additionalFields: sessionAdditionalFields,
      cookieCache: { enabled: true, maxAge: 60 },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      // Better Auth mide en unidades UTF-16; el límite de caracteres lo aplica `checkPassword`. Un
      // carácter ocupa como mucho dos unidades.
      maxPasswordLength: PASSWORD_MAX_LENGTH * 2,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, token }) =>
        deps.mailer.resetPassword({
          to: user.email,
          name: user.name,
          url: resetPageUrl(deps.appUrl, token),
        }),
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 24 * 60 * 60,
      // El enlace abre una página de la web con un botón que confirma (`VERIFY_PAGE_PATH`), no la
      // API: un escáner de correo o una vista previa que abra el enlace no consume la verificación
      // ni, sin la cookie del alta, anula la contraseña (D31).
      // Quien se registra desde una invitación vuelve a ella tras confirmar (FLUJO §1).
      sendVerificationEmail: ({ user, token, url }) =>
        sendVerification({
          to: user.email,
          name: user.name,
          url: verifyPageUrl(deps.appUrl, token, invitationReturnOf(url)),
        }),
      // La contraseña del alta la eligió quien pidió el alta, no necesariamente quien tiene el
      // buzón (D31). Si el enlace se abre sin la prueba del alta, esa contraseña se anula ANTES de
      // marcar el email como verificado: si anularla falla, la verificación no ocurre. Solo se
      // toca la credencial tal como se leyó: si entretanto se restableció, no se anula.
      afterEmailVerification: async (verified) => {
        await deps.db
          .update(account)
          .set({ signupProofHash: null })
          .where(and(eq(account.userId, verified.id), eq(account.providerId, "credential")));
      },
      beforeEmailVerification: async (pending, request) => {
        const [credential] = await deps.db
          .select({ id: account.id, password: account.password, proof: account.signupProofHash })
          .from(account)
          .where(and(eq(account.userId, pending.id), eq(account.providerId, "credential")))
          .limit(1);
        if (credential?.proof === undefined || credential.proof === null) return;
        const cookie = cookieFrom(request, signupCookieName(pending.email));
        const expected = Buffer.from(credential.proof);
        const given = Buffer.from(cookie === undefined ? "" : hashProof(cookie));
        const fromSignupBrowser =
          given.length === expected.length && timingSafeEqual(given, expected);
        // Desde el navegador del alta no se toca nada aquí: la prueba se borra cuando la
        // verificación ha salido bien (`afterEmailVerification`).
        if (fromSignupBrowser) return;
        await deps.db
          .update(account)
          .set({ signupProofHash: null, password: null })
          .where(
            and(
              eq(account.id, credential.id),
              eq(account.signupProofHash, credential.proof),
              credential.password === null
                ? isNull(account.password)
                : eq(account.password, credential.password),
            ),
          );
      },
    },
    rateLimit: {
      enabled: true,
      customStorage: createIpLimits(),
      window: RATE_LIMITS.defaultPerIp.window,
      max: RATE_LIMITS.defaultPerIp.max,
      customRules: {
        "/sign-in/*": RATE_LIMITS.credentialsPerIp,
        "/sign-up/*": RATE_LIMITS.credentialsPerIp,
        "/send-verification-email": RATE_LIMITS.emailsPerIp,
        "/request-password-reset": RATE_LIMITS.emailsPerIp,
        [HANDLE_AVAILABLE_PATH]: RATE_LIMITS.handleChecksPerIp,
      },
    },
    disabledPaths: closedOrganizationRoutes,
    databaseHooks: {
      session: {
        create: {
          before: async (created, context) => {
            await deps.testHooks?.beforeSessionCreate?.();
            const startedAt = context?.request && authenticatedAtByRequest.get(context.request);
            if (startedAt === undefined) return;
            return { data: { ...created, authenticatedAt: startedAt } };
          },
        },
      },
      account: {
        create: {
          // Alta real con contraseña: el hash de la prueba va en la misma fila, en la transacción.
          // Solo en el alta (que siempre trae petición): otra credencial nueva no lleva prueba.
          before: async (created, context) => {
            const proof = context?.request && proofByRequest.get(context.request);
            if (created.providerId !== "credential" || proof === undefined) return;
            return { data: { ...created, signupProofHash: hashProof(proof) } };
          },
        },
        update: {
          // Una contraseña nueva (restablecida desde el buzón o cambiada con sesión) ya es de su
          // dueño: la prueba se borra en la misma escritura.
          before: async (changes, context) => {
            if (!("password" in changes)) return;
            if (context?.request !== undefined && typeof changes.password === "string") {
              writtenPasswordByRequest.set(context.request, changes.password);
            }
            const expected =
              context?.path === "/reset-password"
                ? PASSWORD_RESET_MARK
                : context?.request && passwordChangedAtByRequest.get(context.request);
            return {
              data: {
                ...changes,
                signupProofHash: null,
                ...(expected === undefined ? {} : { passwordChangedAt: expected }),
              },
            };
          },
        },
      },
      user: {
        create: {
          // Registro limitado (D24). Un 403 aquí hace que Better Auth responda con el alta
          // simulada, la misma que a un email ya registrado: nadie sabe si el email entró.
          before: async (user, context) => {
            const fallback = context?.context.adapter;
            if (fallback === undefined || !(await maySignUp(user.email, fallback))) {
              throw new APIError("FORBIDDEN");
            }
            await deps.testHooks?.beforeUserCreate?.();
          },
        },
      },
    },
    hooks: {
      // El alta responde siempre lo mismo, sin datos de la cuenta: la real y la simulada (email ya
      // registrado o no permitido) no se distinguen ni por sus fechas ni por su id.
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-out") {
          keepSessionCookie(ctx.context.responseHeaders, ctx.context.authCookies.sessionToken.name);
        }
        if (ctx.path === "/reset-password") return signInAfterReset(ctx);
        // Solo por HTTP: una llamada desde el servidor (`auth.api.listSessions`) recibe su lista.
        if (ctx.path === "/list-sessions" && ctx.request !== undefined) {
          return withoutSessionTokens(ctx.context.returned);
        }
        if (ctx.path !== "/sign-up/email") return;
        const returned = ctx.context.returned;
        const email = (ctx.body as Record<string, unknown> | undefined)?.["email"];
        if (returned instanceof APIError || returned instanceof Error) {
          // Otra alta del mismo email ganó la carrera entre la búsqueda y la inserción (fila 31):
          // esta responde como la simulada, sin delatar que la cuenta acaba de crearse.
          const lostRace =
            returned instanceof APIError &&
            returned.statusCode === 422 &&
            typeof email === "string" &&
            (await ctx.context.internalAdapter.findUserByEmail(email)) !== null;
          if (!lostRace) return;
          // Better Auth conserva el código del error aunque el hook cambie el cuerpo; con una
          // `Response` manda su código, y le añade las cabeceras del hook (la cookie). Lo vigila
          // signup-race-pg.test.ts.
          ackSignUp(ctx, email);
          return new Response(JSON.stringify({ status: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return ackSignUp(ctx, email);
      }),
      before: createAuthMiddleware(async (ctx) => {
        const body = (ctx.body ?? {}) as Record<string, unknown>;
        if (ctx.path === "/sign-in/email" && ctx.request !== undefined) {
          // Antes de leer la contraseña: si cambia después, la sesión que abra no nacerá.
          authenticatedAtByRequest.set(ctx.request, await databaseNow());
        }
        if (ctx.path === "/sign-in/email" && typeof body["email"] === "string") {
          try {
            await signInPerEmail.consume(body["email"].trim().toLowerCase());
          } catch (error) {
            if (!(error instanceof RateLimiterRes)) throw error;
            throw reject("TOO_MANY_REQUESTS", "TOO_MANY_ATTEMPTS", "Too many sign-in attempts");
          }
        }
        // Las rutas que cambian la cuenta o la sesión leen la sesión de la base, no de la cookie
        // cacheada: una sesión revocada o cerrada al restablecer la contraseña ya no vale (TRD §9).
        let fresh: FreshSession;
        if (FRESH_SESSION_ROUTES.has(ctx.path)) {
          const found = await getSessionFromCtx(ctx, { disableCookieCache: true });
          if (found === null) throw new APIError("UNAUTHORIZED");
          fresh = found;
        }
        if (ctx.path === "/verify-email") {
          // Solo desde la página de confirmación de Foco (mismo origen): ni un escáner de correo ni
          // una navegación desde otro sitio verifican ni abren sesión (D31).
          if (ctx.headers?.get("sec-fetch-site") !== "same-origin") {
            throw new APIError("FORBIDDEN", {
              code: "CONFIRM_FROM_FOCO",
              message: "Confirm from Foco",
            });
          }
        }
        if (ctx.path === "/sign-up/email") {
          // Sin petición no hay navegador que guarde la prueba (D31): Foco no da de alta así.
          if (ctx.request === undefined) {
            throw reject("BAD_REQUEST", "SIGNUP_NEEDS_BROWSER", "Sign up from the browser");
          }
          if (typeof body["email"] === "string") {
            proofByRequest.set(ctx.request, signupProofOf(ctx.request, body["email"]));
          }
          checkProfile(body, true);
          await checkHandleFree(ctx, body);
        }
        if (ctx.path === "/update-user") {
          checkProfile(body, false);
          if ("handle" in body && body["handle"] !== fresh?.user["handle"]) {
            await checkHandleFree(ctx, body);
          }
        }
        const password =
          ctx.path === "/sign-up/email"
            ? body["password"]
            : ctx.path === "/reset-password" || ctx.path === "/change-password"
              ? body["newPassword"]
              : undefined;
        if (typeof password === "string") {
          const identity =
            ctx.path === "/sign-up/email"
              ? {
                  email: typeof body["email"] === "string" ? body["email"] : undefined,
                  handle: typeof body["handle"] === "string" ? body["handle"] : undefined,
                }
              : await identityFor(ctx, body, fresh);
          const problem = checkPassword(password, identity);
          if (problem !== null) {
            throw reject("BAD_REQUEST", `PASSWORD_${problem.toUpperCase()}`, "Weak password");
          }
        }
        if (ctx.path === "/reset-password" && ctx.request !== undefined) {
          const owner = await resetOwner(ctx, body);
          if (owner !== null) resetUserByRequest.set(ctx.request, owner);
        }
        if (ctx.path === "/change-password" && fresh !== undefined && ctx.request !== undefined) {
          // La escritura llevará este instante: si un restablecimiento cambia la contraseña antes,
          // el trigger la rechaza y no se abre sesión con una credencial superada.
          const [credential] = await deps.db
            .select({ changedAt: account.passwordChangedAt })
            .from(account)
            .where(and(eq(account.userId, fresh.user.id), eq(account.providerId, "credential")))
            .limit(1);
          if (credential !== undefined) {
            passwordChangedAtByRequest.set(ctx.request, credential.changedAt);
          }
        }
        if (ctx.path === "/change-password") {
          // El trigger de `account` cierra todas las sesiones al cambiar la contraseña; con esto
          // Better Auth abre una nueva para quien la cambia en vez de dejarle fuera.
          return { context: { body: { ...body, revokeOtherSessions: true } } };
        }
      }),
    },
    // Los mensajes de Better Auth pueden llevar emails o el error de base con sus parámetros: van
    // al log de Foco reducidos con `errorDiagnostics`, nunca tal cual.
    logger: {
      level: "warn",
      log: (level, message, ...args) => {
        const errors = args
          .filter((arg) => arg instanceof Error)
          .map((arg) => errorDiagnostics(arg, { messages: false }));
        deps.log[level]({ source: "better-auth", errors }, sanitizeAuthLog(message));
      },
    },
    plugins: [orgPlugin, handleAvailability()],
  } satisfies BetterAuthOptions;

  return betterAuth(options);
}

export type Auth = ReturnType<typeof createAuth>;
