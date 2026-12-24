// Cuándo se vuelve a leer tras un cambio ajeno. Los avisos seguidos se juntan en una lectura; uno que
// llega durante ella pide otra al terminar (la que está en curso pudo salir antes del cambio). Y
// mientras un cambio propio está pintado y aún viaja, o se arrastra una tarjeta, se espera: lo leído
// sería anterior a él y lo desharía en pantalla por un momento.

import { apiError } from "../api/errors";

/** Junta la ráfaga de eventos de una misma acción. */
export const GATHER_MS = 100;
/** Tras una lectura que falló. */
export const RETRY_MS = 5_000;

let holds = 0;
const waiting = new Set<() => void>();

/** Retiene las relecturas hasta que se llame a lo que devuelve. */
export function holdRefresh(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    if (holds > 0) return;
    const ready = [...waiting];
    waiting.clear();
    for (const run of ready) run();
  };
}

/** Un pedido de relectura: llamarlo muchas veces seguidas lee una sola. Si `read` falla, se repite. */
export function createRefresher(read: () => Promise<unknown>): () => void {
  let asked = false;
  let busy = false;
  const start = () => {
    if (holds > 0) {
      waiting.add(start);
      return;
    }
    asked = false;
    void read().then(
      () => {
        busy = false;
        if (asked) schedule(GATHER_MS);
      },
      // El aviso ya no se repetirá, ni al reconectar: hay que leerlo cuando se pueda.
      () => schedule(RETRY_MS),
    );
  };
  const schedule = (wait: number) => {
    busy = true;
    setTimeout(start, wait);
  };
  return () => {
    asked = true;
    if (!busy) schedule(GATHER_MS);
  };
}

/** Lo que se veía ya no está a su alcance: la página lo dirá al volver a pedirse. */
const NO_ACCESS = new Set(["NOT_FOUND", "FORBIDDEN", "UNAUTHORIZED"]);

/**
 * Pide la página entera si lo que se ve cambió. Una comprobación que no llegó a responder no dice que
 * haya cambiado: se repite más tarde. Pedir ahí la página sería peor: Safari corta lo que está en
 * camino al salir de ella, la petición de la página también fallaría y Next, al fallar, vuelve a
 * cargar la dirección actual, con lo que deshace la navegación de la persona.
 */
export async function refreshIfChanged(
  changed: () => Promise<boolean>,
  refresh: () => void,
  /** Abortada cuando lo que se comparaba ya no está en pantalla: ni se pide nada ni se repite. */
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return;
  try {
    const isOther = await changed();
    if (isOther && !signal.aborted) refresh();
  } catch (error) {
    if (signal.aborted) return;
    if (NO_ACCESS.has(apiError(error).code ?? "")) refresh();
    else setTimeout(() => void refreshIfChanged(changed, refresh, signal), RETRY_MS);
  }
}
