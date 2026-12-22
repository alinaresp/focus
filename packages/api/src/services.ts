// Lo que la API necesita del proceso que la sirve (la web): base, sesión, emails y configuración.
// Los emails se describen por su forma para no atar `api` a `@foco/email`.
import {
  activeWorkspaceOf,
  type Auth,
  type Db,
  type InvitationEmail,
  type SessionLimiter,
} from "@foco/core";

export interface SessionInfo {
  sessionId: string;
  userId: string;
  /** Siempre el de la base (D38): la cookie cacheada puede traer uno anterior hasta 60 s. */
  activeWorkspaceId: string | null;
}

/** Sesión de la petición. Con `fresh`, leída de la base y no de la cookie cacheada (TRD §9): así
 * se lee en toda gestión de cuenta, workspace y personas. Las cookies que la lectura renueve
 * (la cacheada al caducar, la de sesión al extenderse) se añaden a `responseHeaders`; con `null`
 * nadie las entregaría (una página del servidor) y la sesión no se alarga: si se alargara en la
 * base sin cookie nueva, la siguiente respuesta que sí puede entregarla ya no la renovaría. */
export type SessionReader = (
  headers: Headers,
  fresh: boolean,
  responseHeaders: Headers | null,
) => Promise<SessionInfo | null>;

type InvitationParams = Omit<InvitationEmail, "invitationId"> & { url: string };

/** Emails de cuenta que envía la API tras confirmar un caso de uso. `@foco/email` lo cumple. */
export interface ApiMailer {
  invitation(params: InvitationParams): Promise<void>;
  ownershipTransfer(params: {
    to: string;
    name: string;
    previousOwnerName: string;
    workspaceName: string;
    url: string;
  }): Promise<void>;
}

export interface Services {
  db: Db;
  /** APP_URL, sin barra final: base de los enlaces de los emails. */
  appUrl: string;
  /** FOCO_SIGNUP_EMAILS, en minúsculas. */
  signupEmails: readonly string[];
  mailer: ApiMailer;
}

/** Lector de sesión sobre la instancia de Better Auth de `core` (`auth.api.getSession`). La cookie
 * cacheada vale para saber quién es; el workspace activo se lee siempre de la base (D38). Con
 * `limiter`, una sesión que ya agotó su cupo (D51) se rechaza antes de esa lectura: pasado el
 * límite, una petición no toca la base. */
export function sessionReaderFrom(auth: Auth, db: Db, limiter?: SessionLimiter): SessionReader {
  return async (headers, fresh, responseHeaders) => {
    const { headers: set, response: found } = await auth.api.getSession({
      headers,
      query: { disableCookieCache: fresh, disableRefresh: responseHeaders === null },
      returnHeaders: true,
    });
    for (const cookie of set?.getSetCookie() ?? []) responseHeaders?.append("set-cookie", cookie);
    if (found === null) return null;
    const sessionId = found.session.id;
    await limiter?.ensureWithin(sessionId);
    return {
      sessionId,
      userId: found.user.id,
      // Leída de la base, la sesión ya lo trae; desde la cookie cacheada, puede ser uno anterior.
      activeWorkspaceId: fresh
        ? (found.session.activeOrganizationId ?? null)
        : await activeWorkspaceOf(db, sessionId),
    };
  };
}
