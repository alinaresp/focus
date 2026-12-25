// Aviso de que empieza una navegación. Lo manda `instrumentation-client.ts`, el único sitio donde
// Next lo cuenta, y lo escucha «Cargando…».
type Listener = (url: string) => void;
const listeners = new Set<Listener>();

export function announceNavigation(url: string): void {
  for (const listener of listeners) listener(url);
}

export function onNavigation(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
