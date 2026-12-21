// Manejador HTTP del router para la ruta `/api/trpc` de la web. El `requestId` se genera antes que
// el contexto: un fallo al crearlo también queda en el log con él (onError) y en la respuesta.
import { type createLogger, errorDiagnostics } from "@foco/core";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "./router";
import type { Services, SessionReader } from "./services";

export const API_ENDPOINT = "/api/trpc";

export interface ApiHandlerOptions {
  services: Services;
  readSession: SessionReader;
  log: ReturnType<typeof createLogger>;
}

export function createApiHandler(options: ApiHandlerOptions) {
  return (request: Request): Promise<Response> => {
    const requestId = crypto.randomUUID();
    return fetchRequestHandler({
      endpoint: API_ENDPOINT,
      router: appRouter,
      req: request,
      createContext: () => ({
        requestId,
        log: options.log,
        services: options.services,
        session: (fresh: boolean) => options.readSession(request.headers, fresh),
      }),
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
