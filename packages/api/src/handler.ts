// Manejador HTTP del router para la ruta `/api/trpc` de la web. El `requestId` se genera antes que
// el contexto: un fallo al crearlo también queda en el log con él (onError) y en la respuesta.
import { type createLogger, errorDiagnostics } from "@foco/core";
import { TRPC_ERROR_CODES_BY_KEY } from "@trpc/server/rpc";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { ERROR_MESSAGES } from "./errors";
import { appRouter } from "./router";
import type { Services, SessionInfo, SessionReader } from "./services";

export const API_ENDPOINT = "/api/trpc";

export interface ApiHandlerOptions {
  services: Services;
  readSession: SessionReader;
  log: ReturnType<typeof createLogger>;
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
    });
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
    return fetchRequestHandler({
      endpoint: API_ENDPOINT,
      router: appRouter,
      req: request,
      createContext: ({ resHeaders }) => ({
        requestId,
        log: options.log,
        services: options.services,
        session: sessionOnce(options.readSession, request.headers, resHeaders),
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
