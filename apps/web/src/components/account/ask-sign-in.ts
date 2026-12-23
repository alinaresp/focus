// Pedir que se vuelva a entrar desde cualquier sitio de la app: el aviso de sesión cerrada o un cambio
// que no se guardó por eso. Lo muestra el marco de la app; en una pantalla sin él no pasa nada.
type Listener = () => void;
const listeners = new Set<Listener>();

export function askSignIn(): void {
  for (const listener of listeners) listener();
}

export function onAskSignIn(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
