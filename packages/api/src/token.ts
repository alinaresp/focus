// Quién llama con un token personal (TRD §9): `Authorization`, `X-Foco-Workspace`, `X-Foco-Client` y
// `X-Foco-Client-Label`. Con `Authorization`, la cookie no cuenta: un token que no vale no pasa a ser
// la sesión del navegador.
import {
  type Actor,
  bearerValue,
  Invalid,
  type Scope,
  type SessionLimiter,
  verifyToken,
  workspaceByKey,
} from "@foco/core";
import { PublicError } from "./errors";
import type { Services } from "./services";

type TokenActor = Extract<Actor, { via: "token" }>;

export interface TokenCaller {
  tokenId: string;
  scopes: readonly Scope[];
  /** Con el workspace de la cabecera, que se busca aquí y no antes: primero van los scopes. */
  actor: () => Promise<TokenActor>;
}

const LABEL_MAX = 40;

/** Quien dice ser el cliente MCP, como texto de una línea: sin controles ni marcas invisibles. */
function labelFrom(header: string | null): string | undefined {
  const printable = (header ?? "")
    .replaceAll(/[\p{C}\p{Zl}\p{Zp}]/gu, "")
    .replaceAll(/\s+/gu, " ")
    .trim();
  const label = [...printable].slice(0, LABEL_MAX).join("").trim();
  return label === "" ? undefined : label;
}

/** La IP que pone el proxy, como la lee Better Auth: la primera de `x-forwarded-for`. */
const ipOf = (headers: Headers) =>
  headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64) || "desconocida";

async function readToken(
  { db }: Pick<Services, "db">,
  headers: Headers,
  invalidTokens: SessionLimiter,
): Promise<TokenCaller> {
  const value = bearerValue(headers.get("authorization") ?? "");
  const verified = value === null ? null : await verifyToken(db, value);
  if (verified === null) {
    // Solo cuentan los que no valen: quien tiene uno bueno no paga los intentos de su vecino de red.
    await invalidTokens.consume(ipOf(headers));
    throw new PublicError("UNAUTHORIZED", { reason: "token_invalid" }, undefined);
  }
  const client = headers.get("x-foco-client");
  if (client !== "cli" && client !== "mcp") throw new Invalid("client_invalid", []);
  const { tokenId, userId, scopes } = verified;
  const clientLabel = labelFrom(headers.get("x-foco-client-label"));
  const key = headers.get("x-foco-workspace");
  let actor: Promise<TokenActor> | undefined;
  const build = async (): Promise<TokenActor> => ({
    via: "token",
    userId,
    tokenId,
    scopes,
    client,
    activeWorkspaceId: key === null ? null : await workspaceByKey(db, { userId, key }),
    ...(clientLabel === undefined ? {} : { clientLabel }),
  });
  return { tokenId, scopes, actor: () => (actor ??= build()) };
}

/** El token de la petición, leído una vez aunque sea un lote; `null` si no trae `Authorization`. */
export function tokenOnce(
  services: Pick<Services, "db">,
  headers: Headers,
  invalidTokens: SessionLimiter,
): (() => Promise<TokenCaller>) | null {
  if (!headers.has("authorization")) return null;
  let read: Promise<TokenCaller> | undefined;
  return () => (read ??= readToken(services, headers, invalidTokens));
}
