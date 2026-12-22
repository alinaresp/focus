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
export { activeWorkspaceOf, setActiveWorkspace } from "./auth/active-workspace";
export type { AccountMailer, Auth, AuthDeps } from "./auth/better-auth";
export { checkPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./auth/password-policy";
export type { PasswordProblem } from "./auth/password-policy";
export type { Actor } from "./auth/can";
export type { Db } from "./db/client";
export { connectDb } from "./db/connect";
export type { DbConnection } from "./db/connect";
export type { InvitationEmail } from "./invitations/message";
export { listWorkspaces } from "./usecases/workspaces/list";
export { suggestWorkspaceKey } from "./usecases/workspaces/suggest-key";
export { canCreateWorkspace } from "./usecases/workspaces/can-create";
export { resolveHome } from "./usecases/workspaces/home";
export { workspaceSettings } from "./usecases/workspaces/settings";
export type { WorkspaceSettings } from "./usecases/workspaces/settings";
export type { Home } from "./usecases/workspaces/home";
export { createWorkspace } from "./usecases/workspaces/create";
export { renameWorkspace } from "./usecases/workspaces/rename";
export { deleteWorkspace } from "./usecases/workspaces/delete";
export { transferOwnership } from "./usecases/workspaces/transfer-ownership";
export { listMembers } from "./usecases/members/list";
export type { PeopleList } from "./usecases/members/list";
export { removeMember } from "./usecases/members/remove";
export { changeMemberRole } from "./usecases/members/change-role";
export { createInvitation } from "./usecases/invitations/create";
export { cancelInvitation } from "./usecases/invitations/cancel";
export { resendInvitation } from "./usecases/invitations/resend";
export { acceptInvitation } from "./usecases/invitations/accept";
export {
  type InvitationAccess,
  type InvitationPreview,
  previewInvitation,
} from "./usecases/invitations/preview";
export { drainOutbox, OUTBOX_BATCH } from "./events/outbox";
export type { StoredEvent } from "./events/outbox";
export { LISTEN_CHANNELS, listen } from "./events/listen";
export type { Listener, ListenChannel } from "./events/listen";
export { liveSessions, socketSession } from "./auth/sessions";
export type { SocketSession } from "./auth/sessions";
export { accessLossAccounts, eventChannels } from "./realtime/channels";
export { createJobs, EVENT_PROCESS } from "./jobs/queue";
export type { EventProcessData, Jobs, JobsOptions } from "./jobs/queue";
export { checkHealth, HEALTH_TIMEOUT_MS, pingDb } from "./health";
export type { HealthReport, HealthScope } from "./health";
export { processEvent } from "./usecases/events/process";
export { authorizeSubscription } from "./usecases/realtime/authorize-subscription";
export { recheckSubscriptions } from "./usecases/realtime/recheck-subscriptions";
export type { Subscription } from "./usecases/realtime/recheck-subscriptions";
export { filterRecipients } from "./usecases/realtime/filter-recipients";
export type { Outcome } from "./usecases/realtime/filter-recipients";
