// Qué falló al abrir una página, para su página de error. En producción el navegador solo recibe el
// `digest` del error del servidor, nunca su mensaje.
export const BUSY_DIGEST = "foco:busy";

/** `busy`: se agotó un límite y basta con esperar. `code`, el que también está en el log. */
export function pageProblem(error: unknown): { busy: boolean; code: string | null } {
  const digest =
    typeof error === "object" && error !== null && "digest" in error ? error.digest : undefined;
  if (digest === BUSY_DIGEST) return { busy: true, code: null };
  return { busy: false, code: typeof digest === "string" && digest !== "" ? digest : null };
}
