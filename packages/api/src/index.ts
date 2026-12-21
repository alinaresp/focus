// Punto de entrada de @foco/api: el router tRPC y su contexto. Los routers de dominio llegan en
// F0-T13.
export { ERROR_MESSAGES, PublicError, toPublicError } from "./errors";
export type { PublicErrorData } from "./errors";
export { procedure, router } from "./trpc";
export type { Context } from "./trpc";
