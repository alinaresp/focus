// Lo que la API necesita del proceso que la sirve (la web): base, sesión, emails y configuración.
// Se describe por su forma para no atar `api` a Better Auth ni a `@foco/email`.
import type { Db, InvitationEmail } from "@foco/core";

export interface SessionInfo {
  userId: string;
  activeWorkspaceId: string | null;
}

/** Sesión de la petición. Con `fresh`, leída de la base y no de la cookie cacheada (TRD §9): así
 * se lee en toda gestión de cuenta, workspace y personas. */
export type SessionReader = (headers: Headers, fresh: boolean) => Promise<SessionInfo | null>;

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

/** Lector de sesión sobre Better Auth (`auth.api.getSession`). */
export function sessionReaderFrom(auth: {
  api: {
    getSession(options: {
      headers: Headers;
      query?: { disableCookieCache?: boolean };
    }): Promise<{ user: { id: string }; session: { activeOrganizationId?: string | null } } | null>;
  };
}): SessionReader {
  return async (headers, fresh) => {
    const found = await auth.api.getSession({
      headers,
      query: { disableCookieCache: fresh },
    });
    if (found === null) return null;
    return { userId: found.user.id, activeWorkspaceId: found.session.activeOrganizationId ?? null };
  };
}
