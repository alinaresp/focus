// Punto de entrada de @foco/core.
export {
  DEV_AUTH_SECRET,
  EnvError,
  FOCO_ENVS,
  loadEnv,
  loadEnvOrExit,
  resolveFocoEnv,
} from "./env";
export type { Env, FocoEnv, Service } from "./env";
export { createLogger } from "./log";
export type { LoggerOptions, LogLevel } from "./log";
export { Conflict, Forbidden, Invalid, NotFound, RateLimited } from "./errors";
export type { DomainError } from "./errors";
export { errorDiagnostics } from "./error-diagnostics";
