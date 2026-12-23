// Conexión de tiempo real de la pestaña (TRD §8): un solo WebSocket para todas las pantallas
// abiertas, que se abre con la primera suscripción y se cierra al irse la última. Sin React, para
// probarla sola. La reconexión y la puesta al día llegan en F1-T21: hoy, si el socket cae, se vuelve
// a abrir al recargar o al entrar en otra pantalla.
import {
  type ChannelName,
  type ClientMessage,
  type PresentPerson,
  serverMessage,
} from "@foco/core/realtime-protocol";

/** El worker cierra a los 60 s sin `ping` (TRD §8). */
const PING_MS = 25_000;
/** Margen antes de cerrar sin suscripciones: al navegar, la pantalla nueva reutiliza el socket. */
const CLOSE_MS = 1_000;

/** La URL del socket: una ruta (`/ws`) es del mismo origen que la página. */
export function socketUrl(configured: string, origin: string): string {
  const url = new URL(configured, origin);
  if (url.protocol === "http:") url.protocol = "ws:";
  if (url.protocol === "https:") url.protocol = "wss:";
  return url.toString();
}

/** `null`: no se sabe quién hay (sin conexión, o sin acceso ya). */
type OnPresence = (users: PresentPerson[] | null) => void;

export interface Realtime {
  /** Avisa de que esta pestaña está viendo el canal y dice quiénes más lo ven; devuelve cómo dejarlo. */
  watch(channel: ChannelName, onPresence: OnPresence): () => void;
}

export function createRealtime(
  open: () => WebSocket,
  page: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">,
): Realtime {
  const watchers = new Map<ChannelName, Set<OnPresence>>();
  /** La última lista de cada canal, para quien se apunta después. */
  const latest = new Map<ChannelName, PresentPerson[]>();
  let socket: WebSocket | null = null;
  let ready = false;
  let ping: ReturnType<typeof setInterval> | undefined;
  let closing: ReturnType<typeof setTimeout> | undefined;

  const send = (message: ClientMessage) => {
    if (ready) socket?.send(JSON.stringify(message));
  };
  const state = () => (page.visibilityState === "visible" ? "here" : "away");
  const onVisibility = () => {
    for (const channel of watchers.keys()) send({ t: "presence", channel, state: state() });
  };

  const publish = (channel: ChannelName, users: PresentPerson[] | null) => {
    if (users === null) latest.delete(channel);
    else if (watchers.has(channel)) latest.set(channel, users);
    for (const listener of watchers.get(channel) ?? []) listener(users);
  };

  const onMessage = (raw: unknown) => {
    let json: unknown;
    try {
      json = JSON.parse(String(raw));
    } catch {
      return;
    }
    // Lo que no es del protocolo se ignora: nada llega a la pantalla sin validar.
    const parsed = serverMessage.safeParse(json);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.t === "ready") {
      ready = true;
      for (const channel of watchers.keys()) send({ t: "sub", channel });
    } else if (message.t === "subscribed") {
      if (watchers.has(message.channel)) {
        send({ t: "presence", channel: message.channel, state: state() });
      }
    } else if (message.t === "presence") publish(message.channel, message.users);
    else if (message.t === "unsubscribed" && message.reason === "access_lost") {
      publish(message.channel, null);
    }
  };

  const drop = () => {
    clearInterval(ping);
    page.removeEventListener("visibilitychange", onVisibility);
    socket = null;
    ready = false;
    // Sin conexión no se sabe quién hay: mejor nadie que una lista vieja.
    for (const channel of [...latest.keys()]) publish(channel, null);
  };

  const connect = () => {
    if (socket !== null) return;
    const opened = open();
    socket = opened;
    ping = setInterval(() => send({ t: "ping" }), PING_MS);
    page.addEventListener("visibilitychange", onVisibility);
    opened.addEventListener("message", (event) => {
      if (socket === opened) onMessage(event.data);
    });
    opened.addEventListener("close", () => {
      if (socket === opened) drop();
    });
  };

  return {
    watch(channel, onPresence) {
      clearTimeout(closing);
      const listeners = watchers.get(channel);
      if (listeners === undefined) {
        watchers.set(channel, new Set([onPresence]));
        send({ t: "sub", channel });
      } else {
        listeners.add(onPresence);
        const users = latest.get(channel);
        if (users !== undefined) onPresence(users);
      }
      connect();
      return () => {
        const current = watchers.get(channel);
        if (current === undefined || !current.delete(onPresence) || current.size > 0) return;
        watchers.delete(channel);
        latest.delete(channel);
        send({ t: "unsub", channel });
        if (watchers.size > 0) return;
        closing = setTimeout(() => {
          const last = socket;
          if (last === null) return;
          drop();
          last.close(1000);
        }, CLOSE_MS);
      };
    },
  };
}
