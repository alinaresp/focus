// Instancia de tRPC de Foco. Todo procedimiento parte de `procedure`, cuyo primer middleware traduce
// los errores (errors.ts) y registra el detalle; el formateador solo deja salir lo público.
import {
  type Actor,
  type createLogger,
  errorDiagnostics,
  type Scope,
  type SessionLimiter,
} from "@foco/core";
import { initTRPC, TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { TRPC_ERROR_CODES_BY_KEY } from "@trpc/server/rpc";
import { PublicError, toPublicError, type PublicErrorData } from "./errors";
import type { Services, SessionInfo } from "./services";
import type { TokenCaller } from "./token";

export interface Context {
  requestId: string;
  log: ReturnType<typeof createLogger>;
  services: Services;
  /** La sesión se lee al usarla, dentro de los middlewares: si falla, el error pasa por
   * `translateErrors` y queda en el log con el `requestId`. */
  session: (fresh: boolean) => Promise<SessionInfo | null>;
  /** El token de `Authorization`; `null` si no la trae. Con ella, la cookie no se mira. */
  token: (() => Promise<TokenCaller>) | null;
  /** Límite por sesión o por token (D19): cada procedimiento gasta un punto. */
  limitSession: SessionLimiter;
  /** Límite por IP de lo que contesta sin sesión. */
  limitPublicRead: () => Promise<void>;
  /** Límite por cuenta de lo que manda emails. */
  limitEmails: SessionLimiter;
}

/** Los scopes con los que un token puede llamar al procedimiento; sin ellos, solo una sesión web. */
export interface Meta {
  scopes?: readonly Scope[];
}

const t = initTRPC
  .context<Context>()
  .meta<Meta>()
  .create({
    // Sin trazas en la respuesta, también en desarrollo.
    isDev: false,
    errorFormatter({ error, ctx }) {
      const publicError = error instanceof PublicError ? error : toPublicError(error);
      // Sin `path`: el cliente ya sabe a qué llamó. Solo los campos públicos, uno a uno: nada que
      // venga en `publicData` además de ellos llega al cliente.
      const { reason, fields, retryAfterSeconds } = publicError.publicData;
      const data: PublicErrorData & { code: string; httpStatus: number; requestId?: string } = {
        code: publicError.code,
        httpStatus: getHTTPStatusCodeFromError(publicError),
        ...(ctx === undefined ? {} : { requestId: ctx.requestId }),
        ...(typeof reason === "string" ? { reason } : {}),
        ...(Array.isArray(fields) ? { fields: fields.filter((f) => typeof f === "string") } : {}),
        ...(typeof retryAfterSeconds === "number" ? { retryAfterSeconds } : {}),
      };
      return {
        message: publicError.message,
        code: TRPC_ERROR_CODES_BY_KEY[publicError.code],
        data,
      };
    },
  });

const translateErrors = t.middleware(async ({ ctx, next, path }) => {
  const result = await next();
  if (result.ok) return result;
  const publicError = toPublicError(result.error);
  // Nunca el error tal cual: su mensaje o su traza pueden llevar datos de usuario. Un error del
  // cliente (4xx) se registra sin mensajes: los provoca la entrada, que puede citarse en ellos.
  const serverFailure = getHTTPStatusCodeFromError(publicError) >= 500;
  const detail = {
    errors: errorDiagnostics(result.error, { messages: serverFailure }),
    path,
    requestId: ctx.requestId,
  };
  if (serverFailure) {
    ctx.log.error(detail, "error interno en tRPC");
  } else {
    ctx.log.debug({ ...detail, code: publicError.code }, "error de dominio en tRPC");
  }
  throw publicError;
});

export const router = t.router;
export const procedure = t.procedure.use(translateErrors);

type SessionActor = Extract<Actor, { via: "session" }>;

/** El actor de la cookie, o `UNAUTHORIZED`. */
async function sessionOf(ctx: Context, fresh: boolean) {
  const session = await ctx.session(fresh);
  if (session === null) throw new TRPCError({ code: "UNAUTHORIZED" });
  await ctx.limitSession.consume(session.sessionId);
  const actor: SessionActor = {
    via: "session",
    userId: session.userId,
    activeWorkspaceId: session.activeWorkspaceId,
  };
  return { actor, sessionId: session.sessionId };
}

/** El token de la petición, ya contado en su límite. */
async function tokenOf(read: () => Promise<TokenCaller>, ctx: Context): Promise<TokenCaller> {
  const token = await read();
  await ctx.limitSession.consume(token.tokenId);
  return token;
}

/** Solo una sesión web (TRD §9): ningún token administra, archiva ni borra (DP-16). */
function withSession(fresh: boolean) {
  return procedure.use(async ({ ctx, next }) => {
    if (ctx.token !== null) {
      await tokenOf(ctx.token, ctx);
      throw new PublicError("FORBIDDEN", { reason: "session_only" }, undefined);
    }
    return next({ ctx: await sessionOf(ctx, fresh) });
  });
}

/** Lecturas: la sesión puede venir de la cookie cacheada (60 s). */
export const sessionProcedure = withSession(false);
/** Gestión de cuenta, workspace y personas: sesión leída de la base (una revocada no administra). */
export const freshSessionProcedure = withSession(true);

/** El campo de una entrada aún sin validar. */
const fieldOf = (raw: unknown, name: string): unknown =>
  typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>)[name] : undefined;

/**
 * Una sesión web o un token con esos scopes. Que falte alguno se dice antes de mirar el workspace o
 * lo que pide, así que la respuesta es la misma exista o no; lo que puede hacer lo decide `core`.
 */
function withScopes(
  scopes: readonly Scope[],
  options: {
    /** Los que además exige una entrada concreta. */
    also?: (raw: unknown) => readonly Scope[];
    /** `workspaceId` filtra datos de la cuenta: no es dónde actúa la petición. */
    anyWorkspace?: boolean;
  } = {},
) {
  return procedure.meta({ scopes }).use(async ({ ctx, next, getRawInput }) => {
    if (ctx.token === null) {
      const { actor } = await sessionOf(ctx, false);
      return next({ ctx: { actor } });
    }
    const token = await tokenOf(ctx.token, ctx);
    const raw = await getRawInput();
    const needed = [...scopes, ...(options.also?.(raw) ?? [])];
    if (!needed.every((scope) => token.scopes.includes(scope))) {
      throw new PublicError("FORBIDDEN", { reason: "scope_missing" }, undefined);
    }
    const actor = await token.actor();
    // Dónde se crea y qué abarca un listado lo dice la cabecera (PRD §5.5): otro en la entrada es un
    // error de quien llama, no una forma de saltársela.
    const asked = fieldOf(raw, "workspaceId");
    if (
      options.anyWorkspace !== true &&
      actor.activeWorkspaceId !== null &&
      typeof asked === "string" &&
      asked.toLowerCase() !== actor.activeWorkspaceId
    ) {
      throw new PublicError(
        "BAD_REQUEST",
        { reason: "workspace_mismatch", fields: ["workspaceId"] },
        undefined,
      );
    }
    return next({ ctx: { actor: actor as Actor } });
  });
}

/** Solo un token, con los scopes que tenga: lo que pregunta sobre sí mismo. */
export const tokenProcedure = procedure.use(async ({ ctx, next }) => {
  if (ctx.token === null) throw new TRPCError({ code: "BAD_REQUEST" });
  const token = await tokenOf(ctx.token, ctx);
  return next({ ctx: { actor: await token.actor() } });
});
export const readProcedure = withScopes(["read"]);
export const writeProcedure = withScopes(["write"]);
/** Lo que se consulta para escribir: ambos. */
export const readWriteProcedure = withScopes(["read", "write"]);
export const focusProcedure = withScopes(["pomodoro"], { anyWorkspace: true });
/** Iniciar foco: ligarlo a una tarea exige además leerla. */
export const startFocusProcedure = withScopes(["pomodoro"], {
  anyWorkspace: true,
  also: (raw) => (fieldOf(raw, "taskId") === undefined ? [] : ["read"]),
});
