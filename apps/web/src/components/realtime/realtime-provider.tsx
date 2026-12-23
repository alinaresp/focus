"use client";

// La conexión de tiempo real de la pestaña, para las pantallas del marco de la app. El servidor pasa
// la URL (`WS_PUBLIC_URL`), que cambia entre desarrollo y producción.
import type { ChannelName, PresentPerson } from "@foco/core/realtime-protocol";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type Connection, createRealtime, type Listener, type Realtime, socketUrl } from "./socket";

/** Uno por pestaña: cada marco de la app (el del workspace, el de una tarea) monta su proveedor, y al
 * pasar de uno a otro se sigue con el mismo socket. */
let shared: { url: string; realtime: Realtime } | null = null;

/** La sesión, de la base y no de la cookie cacheada. Sin respuesta no se sabe: se sigue intentando. */
async function signedIn(): Promise<boolean> {
  try {
    const response = await fetch("/api/auth/get-session?disableCookieCache=true");
    return !response.ok || (await response.json()) !== null;
  } catch {
    return true;
  }
}

function realtimeAt(url: string): Realtime {
  if (shared?.url !== url) {
    const realtime = createRealtime({
      open: () => new WebSocket(socketUrl(url, window.location.origin)),
      page: document,
      network: window,
      signedIn,
    });
    shared = { url, realtime };
  }
  return shared.realtime;
}

const RealtimeContext = createContext<Realtime | null>(null);

export function RealtimeProvider({ url, children }: { url: string; children: ReactNode }) {
  const [realtime] = useState(() =>
    // En el servidor no hay página ni socket; el primer efecto ya corre en el navegador.
    typeof document === "undefined" ? null : realtimeAt(url),
  );
  return <RealtimeContext.Provider value={realtime}>{children}</RealtimeContext.Provider>;
}

/** Escucha unos canales mientras el componente está montado. */
export function useChannels(channels: readonly ChannelName[], listener: Listener): void {
  const realtime = useContext(RealtimeContext);
  const current = useRef(listener);
  useEffect(() => {
    current.current = listener;
  });
  const names = channels.join(" ");
  useEffect(() => {
    if (realtime === null || names === "") return;
    const stop = names.split(" ").map((channel) =>
      realtime.watch(channel, {
        event: (event) => current.current.event?.(event),
        resync: (first) => current.current.resync?.(first),
        lost: () => current.current.lost?.(),
      }),
    );
    return () => {
      for (const leave of stop) leave();
    };
  }, [names, realtime]);
}

/** Quiénes más están viendo el canal, y avisa de que esta pestaña también. `null`, aún no se sabe. */
export function usePresence(channel: ChannelName): PresentPerson[] | null {
  const realtime = useContext(RealtimeContext);
  const [seen, setSeen] = useState<{ channel: string; users: PresentPerson[] | null } | null>(null);
  useEffect(
    () => realtime?.watch(channel, { presence: (users) => setSeen({ channel, users }) }),
    [channel, realtime],
  );
  return seen?.channel === channel ? seen.users : null;
}

/** Tras volver a entrar: conecta ya, sin esperar a que la pestaña se vuelva a mirar. */
export function useReconnect(): () => void {
  const realtime = useContext(RealtimeContext);
  return () => realtime?.reconnect();
}

const nothing = () => () => undefined;

export function useConnection(): Connection {
  const realtime = useContext(RealtimeContext);
  return useSyncExternalStore(
    realtime?.onConnection ?? nothing,
    () => realtime?.connection() ?? "online",
    () => "online",
  );
}
