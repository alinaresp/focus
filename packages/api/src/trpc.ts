// Instancia de tRPC de Foco. Todo procedimiento parte de `procedure`, cuyo primer middleware traduce
// los errores (errors.ts) y registra el detalle; el formateador solo deja salir lo público.
import { type Actor, errorDiagnostics, type createLogger, type SessionLimiter } from "@foco/core";
import { initTRPC, TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { TRPC_ERROR_CODES_BY_KEY } from "@trpc/server/rpc";
import { PublicError, toPublicError, type PublicErrorData } from "./errors";
import type { Services, SessionInfo } from "./services";

export interface Context {
  requestId: string;
  log: ReturnType<typeof createLogger>;
  services: Services;
  /** La sesión se lee al usarla, dentro de los middlewares: si falla, el error pasa por
   * `translateErrors` y queda en el log con el `requestId`. */
  session: (fresh: boolean) => Promise<SessionInfo | null>;
  /** Límite por sesión (D19): cada procedimiento con sesión gasta un punto. */
  limitSession: SessionLimiter;
}

const t = initTRPC.context<Context>().create({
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

/** Actor de sesión (TRD §9): sin sesión, UNAUTHORIZED. */
function withSession(fresh: boolean) {
  return procedure.use(async ({ ctx, next }) => {
    const session = await ctx.session(fresh);
    if (session === null) throw new TRPCError({ code: "UNAUTHORIZED" });
    await ctx.limitSession.consume(session.sessionId);
    const actor: Actor = {
      via: "session",
      userId: session.userId,
      activeWorkspaceId: session.activeWorkspaceId,
    };
    return next({ ctx: { actor, sessionId: session.sessionId } });
  });
}

/** Lecturas: la sesión puede venir de la cookie cacheada (60 s). */
export const sessionProcedure = withSession(false);
/** Gestión de cuenta, workspace y personas: sesión leída de la base (una revocada no administra). */
export const freshSessionProcedure = withSession(true);
