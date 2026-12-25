// Crear, listar y revocar los tokens personales de la cuenta (PRD §6.5). Como las sesiones, son
// credenciales y no dominio: no emiten eventos (TRD §8) y solo los toca una sesión de la web.
import { randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { type Actor, authorize } from "../auth/can";
import type { Db, Tx } from "../db/client";
import { session, user } from "../db/schema/auth";
import { apiTokens } from "../db/schema/tokens";
import { Conflict, Forbidden, Invalid, NotFound } from "../errors";
import { uuidOrNull } from "../schemas/id";
import { accountCalendar } from "../work/calendar";
import { MAX_TOKENS, type NewTokenInput, newTokenInput, type Scope, TOKEN_PREFIX } from "./values";
import { hashOf } from "./verify";

/** Lo que se ve de un token: nunca su valor ni su hash. */
export interface TokenSummary {
  tokenId: string;
  name: string;
  /** El comienzo del valor, para reconocerlo. */
  prefix: string;
  scopes: Scope[];
  createdAt: string;
  expiresAt: string | null;
  expired: boolean;
  lastUsedAt: string | null;
}

const summary = {
  tokenId: apiTokens.id,
  name: apiTokens.name,
  prefix: apiTokens.prefix,
  scopes: apiTokens.scopes,
  createdAt: apiTokens.createdAt,
  expiresAt: apiTokens.expiresAt,
  expired: sql<boolean>`coalesce(${apiTokens.expiresAt} <= now(), false)`,
  lastUsedAt: apiTokens.lastUsedAt,
};
type Row = Omit<TokenSummary, "scopes"> & { scopes: string[] };

const instant = (value: string) => Temporal.Instant.from(value).toString();
const summaryOf = (row: Row): TokenSummary => ({
  ...row,
  scopes: row.scopes as Scope[],
  createdAt: instant(row.createdAt),
  expiresAt: row.expiresAt === null ? null : instant(row.expiresAt),
  lastUsedAt: row.lastUsedAt === null ? null : instant(row.lastUsedAt),
});

/** La cuenta que administra sus tokens: la de una sesión web, nunca la de otro token (DP-16). */
async function tokenOwner(tx: Tx, actor: Actor): Promise<string> {
  await authorize(tx, actor, "tokens.manage", { kind: "account" });
  if (actor.via !== "session") throw new Forbidden("account", "tokens.manage");
  return actor.userId;
}

const mine = (userId: string) => and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt));

/** Crea un token y devuelve su valor, que no se puede volver a ver. */
export async function createToken(
  db: Db,
  input: {
    actor: Actor;
    /** La sesión que lo pide: si se cierra mientras tanto, no nace (una contraseña restablecida
     * revoca los tokens que ve; uno creado justo después sobreviviría). */
    sessionId: string;
  } & NewTokenInput,
): Promise<{ token: TokenSummary; value: string }> {
  const { actor, sessionId, ...fields } = input;
  return db.transaction(
    async (tx) => {
      const userId = await tokenOwner(tx, actor);
      const parsed = newTokenInput.safeParse(fields);
      if (!parsed.success) {
        const names = parsed.error.issues.map((issue) => String(issue.path[0] ?? ""));
        throw new Invalid("token_invalid", [...new Set(names)]);
      }
      const { name, scopes, expiresInDays } = parsed.data;
      // De uno en uno por cuenta: si no, dos altas a la vez pasarían del tope.
      await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("no key update");
      const asking = uuidOrNull(sessionId);
      if (asking === null) throw new NotFound("session");
      const own = and(eq(session.id, asking), eq(session.userId, userId));
      await tx.select({ id: session.id }).from(session).where(own).for("share");
      // Ya bloqueada y con la hora de ahora: `now()` es la de antes de esperar los bloqueos.
      const [open] = await tx
        .select({ id: session.id })
        .from(session)
        .where(and(own, gt(session.expiresAt, sql`clock_timestamp()`)));
      if (open === undefined) throw new NotFound("session");
      const [live] = await tx.select({ n: count() }).from(apiTokens).where(mine(userId));
      if (live!.n >= MAX_TOKENS) throw new Conflict("too_many_tokens");

      const secret = randomBytes(32).toString("base64url");
      const value = `${TOKEN_PREFIX}${secret}`;
      const [row] = await tx
        .insert(apiTokens)
        .values({
          userId,
          name,
          tokenHash: hashOf(value).toString("hex"),
          prefix: `${TOKEN_PREFIX}${secret.slice(0, 4)}`,
          scopes,
          // Con el reloj de la base, que es con el que se comprueba. En horas: un día de cambio de
          // hora no la alarga ni la acorta.
          expiresAt:
            expiresInDays === null
              ? null
              : sql`now() + ${expiresInDays * 24}::int * interval '1 hour'`,
        })
        .returning(summary);
      return { token: summaryOf(row!), value };
    },
    // El recuento tras el candado debe ver lo que confirmó el alta anterior.
    { isolationLevel: "read committed" },
  );
}

export interface TokenList {
  tokens: TokenSummary[];
  /** La zona de la cuenta, para sus fechas. */
  timeZone: string;
}

/** Los tokens sin revocar, del más nuevo al más antiguo; los caducados siguen hasta revocarlos. */
export async function listTokens(db: Db, input: { actor: Actor }): Promise<TokenList> {
  return db.transaction(
    async (tx) => {
      const userId = await tokenOwner(tx, input.actor);
      const rows = await tx
        .select(summary)
        .from(apiTokens)
        .where(mine(userId))
        .orderBy(desc(apiTokens.createdAt), desc(apiTokens.id));
      const { timeZone } = await accountCalendar(tx, userId);
      return { tokens: rows.map(summaryOf), timeZone };
    },
    { accessMode: "read only" },
  );
}

/** Revoca un token propio: deja de autenticar en la siguiente petición y un trigger avisa al worker
 * para que cierre sus sockets. Repetirlo no cambia nada; uno ajeno no existe. */
export async function revokeToken(
  db: Db,
  input: { actor: Actor; tokenId: string },
): Promise<{ tokenId: string }> {
  return db.transaction(async (tx) => {
    const userId = await tokenOwner(tx, input.actor);
    const tokenId = uuidOrNull(input.tokenId);
    if (tokenId === null) throw new NotFound("token");
    const [row] = await tx
      .update(apiTokens)
      .set({ revokedAt: sql`coalesce(${apiTokens.revokedAt}, now())` })
      .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)))
      .returning({ tokenId: apiTokens.id });
    if (row === undefined) throw new NotFound("token");
    return row;
  });
}
