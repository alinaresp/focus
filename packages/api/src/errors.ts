// Traducción de errores a TRPCError (ESTANDARES §5). El cliente recibe un mensaje fijo en español y,
// si sirve, un código estable (`reason`), los campos afectados o cuánto esperar; nunca SQL, trazas,
// ids internos ni el mensaje original. El detalle completo va al log con el `requestId`.
import { Conflict, Forbidden, Invalid, NotFound, RateLimited } from "@foco/core";
import { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { ZodError } from "zod";

export const ERROR_MESSAGES = {
  NOT_FOUND: "No existe o no tienes acceso.",
  FORBIDDEN: "No tienes permiso para hacer esto.",
  CONFLICT:
    "No se ha podido guardar porque algo ha cambiado. Revisa los datos e inténtalo otra vez.",
  BAD_REQUEST: "Los datos no son válidos.",
  UNAUTHORIZED: "Inicia sesión para continuar.",
  TOO_MANY_REQUESTS: "Demasiadas peticiones. Espera un momento e inténtalo otra vez.",
  INTERNAL_SERVER_ERROR: "Algo ha fallado. Inténtalo otra vez en un momento.",
} as const satisfies Partial<Record<TRPCError["code"], string>>;

type Code = TRPCError["code"];

/** Mensaje fijo de un código; los que no tienen uno propio usan el genérico de su clase (4xx o 5xx). */
function messageFor(code: Code): string {
  if (code in ERROR_MESSAGES) return ERROR_MESSAGES[code as keyof typeof ERROR_MESSAGES];
  const status = getHTTPStatusCodeFromError(new TRPCError({ code }));
  return status < 500 ? ERROR_MESSAGES.BAD_REQUEST : ERROR_MESSAGES.INTERNAL_SERVER_ERROR;
}

/** Datos que pueden llegar al cliente junto al mensaje. */
export interface PublicErrorData {
  reason?: string;
  fields?: string[];
  retryAfterSeconds?: number;
}

/** Marca de `PublicError` que sobrevive a varias copias del módulo (bundles de Next). */
const PUBLIC_ERROR = Symbol.for("foco.api.public-error");

export class PublicError extends TRPCError {
  readonly [PUBLIC_ERROR] = true;
  constructor(
    code: Code,
    readonly publicData: PublicErrorData,
    cause: unknown,
  ) {
    super({ code, message: messageFor(code), cause });
  }
}

/**
 * ¿Es un `PublicError`, venga de la copia del módulo que venga? Next puede cargar `@foco/api` en
 * más de un bundle (la instrumentación crea los servicios, la página los usa) y entonces
 * `instanceof` falla.
 */
export function isPublicError(error: unknown): error is PublicError {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { [PUBLIC_ERROR]?: unknown })[PUBLIC_ERROR] === true
  );
}

/** Solo un código estable de letras, dígitos, guion bajo y punto puede salir como `reason`. */
const withReason = (reason: string): PublicErrorData =>
  /^[a-z][a-z0-9_.]{0,63}$/.test(reason) ? { reason } : {};
const safeFields = (fields: readonly (string | number | symbol)[][]) =>
  [...new Set(fields.map((path) => path.map(String).join(".")))].filter((f) =>
    /^[A-Za-z0-9_.]{1,100}$/.test(f),
  );

export function toPublicError(error: unknown): PublicError {
  if (error instanceof PublicError) return error;
  if (error instanceof NotFound) return new PublicError("NOT_FOUND", {}, error);
  if (error instanceof Forbidden) return new PublicError("FORBIDDEN", {}, error);
  if (error instanceof Conflict) {
    return new PublicError("CONFLICT", withReason(error.reason), error);
  }
  if (error instanceof Invalid) {
    return new PublicError(
      "BAD_REQUEST",
      { ...withReason(error.reason), fields: safeFields(error.fields.map((f) => [f])) },
      error,
    );
  }
  if (error instanceof RateLimited) {
    return new PublicError(
      "TOO_MANY_REQUESTS",
      { retryAfterSeconds: Math.max(1, Math.ceil(error.retryAfterSeconds)) },
      error,
    );
  }
  if (error instanceof TRPCError) {
    const cause = error.cause;
    // Entrada que no pasa su esquema: tRPC la marca BAD_REQUEST. Una salida que no pasa el suyo
    // llega como INTERNAL_SERVER_ERROR y sigue siéndolo, sin enseñar sus campos.
    if (cause instanceof ZodError && error.code === "BAD_REQUEST") {
      return new PublicError(
        "BAD_REQUEST",
        { fields: safeFields(cause.issues.map((issue) => issue.path)) },
        error,
      );
    }
    // Solo se mira la causa si es un error de dominio; un SyntaxError o un fallo interno, no.
    const domain =
      cause instanceof NotFound ||
      cause instanceof Forbidden ||
      cause instanceof Conflict ||
      cause instanceof Invalid ||
      cause instanceof RateLimited;
    if (domain) return toPublicError(cause);
    // Errores del propio tRPC (JSON mal formado, método no admitido, sin sesión): se conserva su
    // código y su estado HTTP, y se sustituye el mensaje.
    if (error.code !== "INTERNAL_SERVER_ERROR") return new PublicError(error.code, {}, error);
  }
  return new PublicError("INTERNAL_SERVER_ERROR", {}, error);
}
