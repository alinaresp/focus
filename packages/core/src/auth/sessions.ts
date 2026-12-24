// Sesiones de los sockets del worker (TRD §8). El handshake lee la sesión de la base, nunca de la
// cookie cacheada de Better Auth: una cookie robada de una sesión ya revocada no abre un socket
// aunque su caché siga vigente (ws.cookie-stolen-but-session-revoked). Tampoco la alarga: el worker
// no puede devolver cookies renovadas.
import { and, gt, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { session } from "../db/schema/auth";
import { liveTokens } from "../tokens/verify";
import type { Auth } from "./better-auth";

export interface SocketSession {
  sessionId: string;
  userId: string;
  /** Milisegundos desde la época: el worker cierra el socket en ese instante. */
  expiresAtMs: number;
}

export async function socketSession(auth: Auth, headers: Headers): Promise<SocketSession | null> {
  const found = await auth.api.getSession({
    headers,
    query: { disableCookieCache: true, disableRefresh: true },
  });
  if (found === null) return null;
  return {
    sessionId: found.session.id,
    userId: found.user.id,
    // Frontera con Better Auth, que da la caducidad como Date.
    expiresAtMs: found.session.expiresAt.getTime(),
  };
}

/** Sesiones que siguen vivas (existen y no han caducado), con los milisegundos que les quedan según
 * el reloj de Postgres: la web puede haberlas alargado desde que se abrió el socket, y medir lo que
 * queda (no el instante) evita depender de que el reloj del worker coincida con el de la base. */
export async function liveSessions(
  db: Db,
  sessionIds: readonly string[],
): Promise<Map<string, number>> {
  if (sessionIds.length === 0) return new Map();
  const rows = await db
    .select({
      id: session.id,
      remainingMs: sql<number>`(extract(epoch from (${session.expiresAt} - now())) * 1000)::float8`,
    })
    .from(session)
    .where(and(inArray(session.id, [...sessionIds]), gt(session.expiresAt, sql`now()`)));
  return new Map(rows.map((row) => [row.id, Number(row.remainingMs)]));
}

/** Lo mismo para las credenciales de los sockets, sesiones o tokens: sus ids no se repiten. */
export async function liveCredentials(
  db: Db,
  ids: readonly string[],
): Promise<Map<string, number>> {
  const [sessions, tokens] = await Promise.all([liveSessions(db, ids), liveTokens(db, ids)]);
  return new Map([...sessions, ...tokens]);
}
