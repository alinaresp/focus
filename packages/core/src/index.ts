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
export { createDevMailbox, DEV_MAILBOX_LIMIT, DevMailboxInProduction } from "./dev/mailbox";
export type { DevMail, DevMailbox } from "./dev/mailbox";
export {
  AUTH_BASE_PATH,
  createAuth,
  ORGANIZATION_OPEN_ROUTES,
  RATE_LIMITS,
} from "./auth/better-auth";
export type { AccountMailer, Auth, AuthDeps } from "./auth/better-auth";
export { checkPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./auth/password-policy";
export type { PasswordProblem } from "./auth/password-policy";
