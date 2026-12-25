// Manejador HTTP del router para la ruta `/api/trpc` de la web. El `requestId` se genera antes que
// el contexto: un fallo al crearlo también queda en el log con él (onError) y en la respuesta.
import {
  createSessionLimiter,
  type createLogger,
  EMAIL_RATE_LIMIT,
  errorDiagnostics,
  forwardedIp,
  INVALID_TOKEN_RATE_LIMIT,
  PUBLIC_READ_RATE_LIMIT,
  type SessionLimiter,
} from "@foco/core";
import { TRPC_ERROR_CODES_BY_KEY } from "@trpc/server/rpc";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { ERROR_MESSAGES } from "./errors";
import { appRouter } from "./router";
import type { Services, SessionInfo, SessionReader } from "./services";
import { tokenOnce } from "./token";

export const API_ENDPOINT = "/api/trpc";

export interface ApiHandlerOptions {
  services: Services;
  readSession: SessionReader;
  log: ReturnType<typeof createLogger>;
  /** Límite por sesión (D51); la web pasa el mismo a `sessionReaderFrom`. Sin él, uno propio de
   * estas opciones, compartido por el manejador y el llamador creados con ellas. */
  limiter?: SessionLimiter;
  /** Límite por IP de tokens que no valen; sin él, uno propio de estas opciones. */
  invalidTokens?: SessionLimiter;
  /** Límite por IP de lo que contesta sin sesión. */
  publicReads?: SessionLimiter;
  /** Límite por cuenta de lo que manda emails. */
  emails?: SessionLimiter;
}

type Limits = Required<
  Pick<ApiHandlerOptions, "limiter" | "invalidTokens" | "publicReads" | "emails">
>;
const limits = new WeakMap<ApiHandlerOptions, Limits>();

/** Los cupos de estas opciones: los comparten el manejador y el llamador creados con ellas. */
function limitsOf(options: ApiHandlerOptions): Limits {
  let found = limits.get(options);
  if (found === undefined) {
    found = {
      limiter: options.limiter ?? createSessionLimiter(),
      invalidTokens: options.invalidTokens ?? createSessionLimiter(INVALID_TOKEN_RATE_LIMIT),
      publicReads: options.publicReads ?? createSessionLimiter(PUBLIC_READ_RATE_LIMIT),
      emails: options.emails ?? createSessionLimiter(EMAIL_RATE_LIMIT),
    };
    limits.set(options, found);
  }
  return found;
}

/** Lo que el contexto necesita de los cupos para esta petición. */
function contextLimits(options: ApiHandlerOptions, headers: Headers) {
  const { limiter, publicReads, emails } = limitsOf(options);
  return {
    limitSession: limiter,
    limitPublicRead: () => publicReads.consume(forwardedIp(headers) ?? "desconocida"),
    limitEmails: emails,
  };
}

/**
 * Sin respuestas en streaming (JSONL): sus cabeceras salen antes de que terminen los procedimientos
 * y la cookie que renueve la lectura de la sesión se perdería. Quien las pide recibe 406 antes de
 * que se ejecute nada: así ninguna mutación se aplica con una respuesta que su cliente no entiende.
 */
function asksForStreaming(request: Request): boolean {
  if (request.headers.get("trpc-accept")?.trim().toLowerCase() === "application/jsonl") return true;
  // En `Accept`, solo si aparece con una calidad mayor que cero.
  return (request.headers.get("accept") ?? "").split(",").some((entry) => {
    const [type, ...params] = entry.split(";").map((part) => part.trim().toLowerCase());
    if (type !== "application/jsonl") return false;
    const quality = params.find((param) => param.startsWith("q="));
    return quality === undefined || Number(quality.slice(2)) > 0;
  });
}

/**
 * Una lectura de sesión por petición y modo, aunque un lote llame a varios procedimientos: cada
 * renovación de cookie sale una vez. Una lectura de la base sirve también a la cacheada.
 */
function sessionOnce(
  readSession: SessionReader,
  headers: Headers,
  responseHeaders: Headers | null,
): (fresh: boolean) => Promise<SessionInfo | null> {
  const reads = new Map<boolean, Promise<SessionInfo | null>>();
  return (fresh) => {
    const known = reads.get(fresh) ?? (fresh ? undefined : reads.get(true));
    if (known !== undefined) return known;
    const read = readSession(headers, fresh, responseHeaders);
    reads.set(fresh, read);
    return read;
  };
}

/**
 * El router llamado desde el servidor de la web (páginas), con la sesión de las cabeceras de la
 * petición. Una página no puede escribir cookies: la lectura no renueva la sesión, y la siguiente
 * llamada desde el navegador lo hará.
 */
export function createApiCaller(options: ApiHandlerOptions) {
  return (headers: Headers) =>
    appRouter.createCaller({
      requestId: crypto.randomUUID(),
      log: options.log,
      services: options.services,
      session: sessionOnce(options.readSession, headers, null),
      // Una página es siempre de la sesión de su cookie.
      token: null,
      ...contextLimits(options, headers),
    });
}

/**
 * Una mutación con la cookie de sesión solo vale desde la propia web (api.mutation-same-origin):
 * su `Origin` debe ser el de APP_URL, como en el socket (TRD §8). Los navegadores siempre lo mandan
 * en un POST hecho con `fetch` (modo `cors`, el del cliente tRPC), también en páginas con
 * `referrer: no-referrer` como /invitacion: esa política solo lo cambia a `null` fuera del modo
 * `cors` (un formulario), y Foco no manda formularios a la API; lo cubre invitation.e2e.ts. Sin
 * `Origin`, no viene de una página. Sin cookie (el CLI, con token) no se exige. Basta cualquier
 * cookie, no solo la de sesión: así no depende de sus nombres, y sin sesión el 403 en vez del 401
 * no cambia nada para quien llama. Las
 * cookies `SameSite=Lax` ya frenan a otro sitio, pero no a otro origen del mismo sitio (otra
 * aplicación en un subdominio hermano).
 */
function crossOriginWithCookie(request: Request, appUrl: string): boolean {
  if (request.method === "GET" || request.method === "HEAD") return false;
  if (!request.headers.has("cookie")) return false;
  return request.headers.get("origin") !== new URL(appUrl).origin;
}

/** Las respuestas de la API son de una persona: ninguna caché las guarda ni las comparte. */
const NO_STORE = "private, no-store";

export function createApiHandler(options: ApiHandlerOptions) {
  return async (request: Request): Promise<Response> => {
    const requestId = crypto.randomUUID();
    if (asksForStreaming(request)) {
      const body = {
        // El mismo sobre que los errores del router (código JSON-RPC de BAD_REQUEST).
        error: {
          message: ERROR_MESSAGES.BAD_REQUEST,
          code: TRPC_ERROR_CODES_BY_KEY.BAD_REQUEST,
          data: { code: "BAD_REQUEST", httpStatus: 406, requestId },
        },
      };
      return Response.json(body, { status: 406, headers: { "cache-control": NO_STORE } });
    }
    if (crossOriginWithCookie(request, options.services.appUrl)) {
      const body = {
        error: {
          message: ERROR_MESSAGES.FORBIDDEN,
          code: TRPC_ERROR_CODES_BY_KEY.FORBIDDEN,
          data: { code: "FORBIDDEN", httpStatus: 403, requestId },
        },
      };
      return Response.json(body, { status: 403, headers: { "cache-control": NO_STORE } });
    }
    return fetchRequestHandler({
      endpoint: API_ENDPOINT,
      router: appRouter,
      req: request,
      createContext: ({ resHeaders }) => ({
        requestId,
        log: options.log,
        services: options.services,
        // Con `Authorization`, la cookie no cuenta para nada, tampoco en lo que admite a cualquiera.
        session: request.headers.has("authorization")
          ? async () => null
          : sessionOnce(options.readSession, request.headers, resHeaders),
        token: tokenOnce(options.services, request.headers, limitsOf(options).invalidTokens),
        ...contextLimits(options, request.headers),
      }),
      responseMeta: () => ({ headers: new Headers([["cache-control", NO_STORE]]) }),
      onError: ({ error, ctx, path }) => {
        // Con contexto, `translateErrors` ya lo registró; sin él, nadie más lo hace.
        if (ctx !== undefined) return;
        options.log.error(
          { requestId, path, errors: errorDiagnostics(error) },
          "error de tRPC sin contexto",
        );
      },
    });
  };
}
