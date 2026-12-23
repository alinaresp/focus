"use client";

// La conexión de tiempo real de la pestaña, para las pantallas del marco de la app. El servidor pasa
// la URL (`WS_PUBLIC_URL`), que cambia entre desarrollo y producción.
import type { ChannelName, PresentPerson } from "@foco/core/realtime-protocol";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { createRealtime, type Realtime, socketUrl } from "./socket";

/** Uno por pestaña: cada marco de la app (el del workspace, el de una tarea) monta su proveedor, y al
 * pasar de uno a otro se sigue con el mismo socket. */
let shared: { url: string; realtime: Realtime } | null = null;

function realtimeAt(url: string): Realtime {
  if (shared?.url !== url) {
    const open = () => new WebSocket(socketUrl(url, window.location.origin));
    shared = { url, realtime: createRealtime(open, document) };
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

/** Quiénes más están viendo el canal, y avisa de que esta pestaña también. `null`, aún no se sabe. */
export function usePresence(channel: ChannelName): PresentPerson[] | null {
  const realtime = useContext(RealtimeContext);
  const [seen, setSeen] = useState<{ channel: string; users: PresentPerson[] | null } | null>(null);
  useEffect(
    () => realtime?.watch(channel, (users) => setSeen({ channel, users })),
    [channel, realtime],
  );
  return seen?.channel === channel ? seen.users : null;
}
