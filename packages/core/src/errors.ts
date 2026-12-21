// Errores de dominio (ESTANDARES §5). Solo `packages/api` los traduce a TRPCError; su `message` es
// para el log y la API nunca lo reenvía: el cliente recibe un texto fijo y, como mucho, un código.

/** El recurso no existe para el actor: también cuando existe pero no puede verlo (PRD §5.4). */
export class NotFound extends Error {
  override readonly name = "NotFound";
  constructor(readonly resource: string) {
    super(`${resource}: no existe o no es visible`);
  }
}

/** El actor puede ver el recurso, pero no hacer la acción. */
export class Forbidden extends Error {
  override readonly name = "Forbidden";
  constructor(
    readonly resource: string,
    readonly action: string,
  ) {
    super(`${resource}: acción ${action} no permitida`);
  }
}

/** Choque con el estado actual (por ejemplo, un handle ya usado o un cambio concurrente).
 * `reason` es un código estable que el cliente traduce con sus textos; nunca un detalle interno. */
export class Conflict extends Error {
  override readonly name = "Conflict";
  constructor(
    readonly reason: string,
    detail?: string,
  ) {
    super(detail ?? reason);
  }
}

/** Entrada que pasa el esquema pero no la regla de negocio. `fields` nombra los campos afectados. */
export class Invalid extends Error {
  override readonly name = "Invalid";
  constructor(
    readonly reason: string,
    readonly fields: readonly string[] = [],
    detail?: string,
  ) {
    super(detail ?? reason);
  }
}

/** Demasiadas peticiones; `retryAfterSeconds` es cuánto esperar. */
export class RateLimited extends Error {
  override readonly name = "RateLimited";
  constructor(readonly retryAfterSeconds: number) {
    super(`límite de tasa: reintentar en ${retryAfterSeconds} s`);
  }
}

export type DomainError = NotFound | Forbidden | Conflict | Invalid | RateLimited;
