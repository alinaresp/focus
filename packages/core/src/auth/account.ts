// La propia cuenta vista desde la web: quién es (menú de la cuenta) y lo que enseñan sus ajustes, con
// las sesiones abiertas. Como los tokens, no es dominio ni emite eventos: solo una sesión web la lee,
// y siempre la suya. Los cambios van por Better Auth (`/update-user`, `/change-password`,
// `/revoke-other-sessions`).
import { and, desc, eq, gt, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { session, user } from "../db/schema/auth";
import { Forbidden, NotFound } from "../errors";
import { workspaceCreator } from "../workspaces/creators";
import type { Actor } from "./can";

export interface AccountSummary {
  userId: string;
  name: string;
  handle: string;
  image: string | null;
  /** Si puede crear un workspace (PRD DP-01): la opción no aparece para quien no. */
  canCreateWorkspace: boolean;
}

function ownerOf(actor: Actor): string {
  if (actor.via !== "session") throw new Forbidden("account", "account.read");
  return actor.userId;
}

export async function accountSummary(
  db: Db,
  input: { actor: Actor; signupEmails: readonly string[] },
): Promise<AccountSummary> {
  const userId = ownerOf(input.actor);
  return db.transaction(
    async (tx) => {
      const [row] = await tx
        .select({ userId: user.id, name: user.name, handle: user.handle, image: user.image })
        .from(user)
        .where(eq(user.id, userId));
      if (row === undefined) throw new NotFound("account");
      const creator = await workspaceCreator(tx, input.actor, input.signupEmails);
      return { ...row, canCreateWorkspace: creator !== null };
    },
    { accessMode: "read only" },
  );
}

export interface OpenSession {
  sessionId: string;
  /** El `User-Agent` con el que se abrió: lo manda el navegador, es un dato sin comprobar. */
  userAgent: string | null;
  openedAt: string;
  /** La que lo pregunta. */
  current: boolean;
}

export interface AccountSettings {
  name: string;
  handle: string;
  email: string;
  timeZone: string;
  /** La actual primero y las demás de la más nueva a la más antigua. Nunca lleva sus tokens. */
  sessions: OpenSession[];
}

/** Más de estas no se listan: cerrar las demás las cierra todas igual. */
const MAX_SESSIONS = 50;

export async function accountSettings(
  db: Db,
  input: { actor: Actor; sessionId: string },
): Promise<AccountSettings> {
  const userId = ownerOf(input.actor);
  return db.transaction(
    async (tx) => {
      const [row] = await tx
        .select({
          name: user.name,
          handle: user.handle,
          email: user.email,
          timeZone: user.timezone,
        })
        .from(user)
        .where(eq(user.id, userId));
      if (row === undefined) throw new NotFound("account");
      const current = sql<boolean>`${session.id} = ${input.sessionId}`;
      const open = await tx
        .select({
          sessionId: session.id,
          userAgent: session.userAgent,
          openedAt: sql<string>`${session.createdAt}`,
          current,
        })
        .from(session)
        .where(and(eq(session.userId, userId), gt(session.expiresAt, sql`now()`)))
        .orderBy(desc(current), desc(session.createdAt), desc(session.id))
        .limit(MAX_SESSIONS);
      return {
        ...row,
        sessions: open.map((one) => ({
          ...one,
          openedAt: Temporal.Instant.from(one.openedAt).toString(),
        })),
      };
    },
    { accessMode: "read only" },
  );
}
