// Aviso de que empieza una navegación. Lo manda `instrumentation-client.ts`, el único sitio donde
// Next lo cuenta, y lo escucha «Cargando…».
type Listener = (url: string) => void;
const listeners = new Set<Listener>();

export function announceNavigation(url: string): void {
  for (const listener of listeners) listener(url);
}

/** Si ir a `url` es irse de `from`: un ancla o volver a pulsar el enlace de esa página no lo son. */
export function leavesPage(url: string, from = window.location.href): boolean {
  const here = new URL(from);
  const target = new URL(url, from);
  return target.pathname !== here.pathname || target.search !== here.search;
}

export function onNavigation(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
