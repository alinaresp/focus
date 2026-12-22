// Errores de Postgres que un caso de uso traduce a un error de dominio (un choque con otra
// transacción), en vez de dejarlos subir como error interno.

const UNIQUE_VIOLATION = "23505";

/** La restricción única violada (`""` si el driver no la dice), o `undefined` si no es eso. */
export function uniqueViolation(error: unknown): string | undefined {
  let current: unknown = error;
  while (current instanceof Error) {
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };
    if (code === UNIQUE_VIOLATION) return typeof constraint === "string" ? constraint : "";
    current = current.cause;
  }
  return undefined;
}
