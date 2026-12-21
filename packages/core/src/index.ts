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
