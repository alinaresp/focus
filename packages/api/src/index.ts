// Punto de entrada de @foco/api: el router tRPC, su contexto y el manejador HTTP.
export { ERROR_MESSAGES, isPublicError, PublicError, toPublicError } from "./errors";
export type { PublicErrorData } from "./errors";
export { API_ENDPOINT, createApiCaller, createApiHandler } from "./handler";
export type { ApiHandlerOptions } from "./handler";
export { appRouter } from "./router";
export type { AppRouter } from "./router";
export { sessionReaderFrom } from "./services";
export type { ApiMailer, Services, SessionInfo, SessionReader } from "./services";
export {
  focusProcedure,
  freshSessionProcedure,
  procedure,
  readProcedure,
  readWriteProcedure,
  router,
  sessionProcedure,
  startFocusProcedure,
  tokenProcedure,
  writeProcedure,
} from "./trpc";
export type { Context } from "./trpc";
