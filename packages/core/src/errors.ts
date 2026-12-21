// Errores de dominio (ESTANDARES §5). F0-T08 añade Conflict, Invalid y RateLimited y su traducción
// en `packages/api`. El mensaje es para el log: la API nunca lo reenvía tal cual.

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
