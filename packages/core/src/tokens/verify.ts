// De quién es un token que llega en una petición o en un socket (TRD §9). Un valor que no vale da
// siempre lo mismo, `null`: no se dice si está mal escrito, no existe, caducó o se revocó.
import { createHash, timingSafeEqual } from "node:crypto";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { apiTokens } from "../db/schema/tokens";
import { type Scope, TOKEN_PREFIX } from "./values";

export interface VerifiedToken {
  tokenId: string;
  userId: string;
  scopes: Scope[];
  /** Lo que le queda, según el reloj de la base; `null` si no caduca. */
  remainingMs: number | null;
}

/** 32 bytes en base64url. */
const FORMAT = new RegExp(`^${TOKEN_PREFIX}[A-Za-z0-9_-]{43}$`);
const BEARER = /^Bearer +(\S+)$/i;
/** `last_used_at` se renueva como mucho una vez por minuto: no hace falta escribir en cada lectura. */
const TOUCH_SECONDS = 60;

/** Ni revocado ni caducado, con el reloj de la base en ese momento (`now()` es el del comienzo de la
 * transacción, que pudo esperar). */
const live = and(
  isNull(apiTokens.revokedAt),
  or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, sql`clock_timestamp()`)),
);
const touch = sql<boolean>`coalesce(${apiTokens.lastUsedAt} < now() - ${TOUCH_SECONDS}::int * interval '1 second', true)`;
const verified = {
  tokenId: apiTokens.id,
  userId: apiTokens.userId,
  scopes: apiTokens.scopes,
  remainingMs: sql<
    number | null
  >`(extract(epoch FROM (${apiTokens.expiresAt} - clock_timestamp())) * 1000)::float8`,
};
const tokenOf = (row: {
  tokenId: string;
  userId: string;
  scopes: string[];
  remainingMs: number | null;
}): VerifiedToken => ({
  tokenId: row.tokenId,
  userId: row.userId,
  scopes: row.scopes as Scope[],
  remainingMs: row.remainingMs === null ? null : Number(row.remainingMs),
});

export const hashOf = (value: string): Buffer => createHash("sha256").update(value).digest();

/** El token de una cabecera `Authorization`; `null` si no es un único `Bearer` con un valor bien
 * formado (dos cabeceras llegan unidas por una coma). */
export function bearerValue(header: string): string | null {
  const value = BEARER.exec(header)?.[1] ?? "";
  return FORMAT.test(value) ? value : null;
}

export async function verifyToken(db: Db, value: string): Promise<VerifiedToken | null> {
  if (!FORMAT.test(value)) return null;
  // Se busca por el hash: lo que tarde el índice depende de un valor que quien prueba no controla, y
  // no de cuántos caracteres del token acertó.
  const hash = hashOf(value);
  const [row] = await db
    .select({ ...verified, tokenHash: apiTokens.tokenHash, touch })
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, hash.toString("hex")), live));
  if (row === undefined) return null;
  if (!timingSafeEqual(Buffer.from(row.tokenHash, "hex"), hash)) return null;
  if (!row.touch) return tokenOf(row);
  return db.transaction(
    async (tx) => {
      // Primero la fila: si alguien lo está revocando, o caduca mientras se espera, ya no vale ni
      // cuenta como uso.
      const known = eq(apiTokens.id, row.tokenId);
      await tx.select({ id: apiTokens.id }).from(apiTokens).where(known).for("no key update");
      const [used] = await tx
        .update(apiTokens)
        .set({ lastUsedAt: sql`clock_timestamp()` })
        .where(and(known, live))
        .returning(verified);
      return used === undefined ? null : tokenOf(used);
    },
    { isolationLevel: "read committed" },
  );
}

/** De estos tokens, los que siguen valiendo, con los milisegundos que les quedan según el reloj de la
 * base (`Infinity` si no caducan), como `liveSessions`. */
export async function liveTokens(
  db: Db,
  tokenIds: readonly string[],
): Promise<Map<string, number>> {
  if (tokenIds.length === 0) return new Map();
  const rows = await db
    .select({ id: apiTokens.id, remainingMs: verified.remainingMs })
    .from(apiTokens)
    .where(and(inArray(apiTokens.id, [...tokenIds]), live));
  return new Map(
    rows.map((row) => [row.id, row.remainingMs === null ? Infinity : Number(row.remainingMs)]),
  );
}
