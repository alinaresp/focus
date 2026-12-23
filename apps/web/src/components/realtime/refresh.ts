// Cuándo se vuelve a leer tras un cambio ajeno. Los avisos seguidos se juntan en una lectura; uno que
// llega durante ella pide otra al terminar (la que está en curso pudo salir antes del cambio). Y
// mientras un cambio propio está pintado y aún viaja, o se arrastra una tarjeta, se espera: lo leído
// sería anterior a él y lo desharía en pantalla por un momento.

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
