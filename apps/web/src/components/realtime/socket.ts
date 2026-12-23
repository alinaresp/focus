// Conexión de tiempo real de la pestaña (TRD §8): un solo WebSocket para todas las pantallas
// abiertas, que se abre con la primera suscripción y se cierra al irse la última. Sin React, para
// probarla sola.
// - Si se corta, reconecta con espera exponencial y pide, canal a canal, lo que se perdió desde el
//   último evento recibido. Un evento repetido se descarta por su `id` (D23).
// - Un evento solo dice «algo cambió aquí»: quien escucha vuelve a pedir los datos a la API, así que
//   nada de su contenido llega a la pantalla (ws.event-payload-not-trusted-by-client).
// - Con la sesión cerrada no insiste: lo dice, y espera a que la persona vuelva a entrar.
import {
  type ChannelName,
  type ClientMessage,
  CLOSE_CODES,
  MAX_MESSAGES_PER_SECOND,
  parseChannel,
  type PresentPerson,
  type RealtimeEvent,
  serverMessage,
} from "@foco/core/realtime-protocol";

/** El worker cierra a los 60 s sin `ping` (TRD §8). */
const PING_MS = 25_000;
/** Sin ninguna respuesta en este tiempo (al abrir o tras un `ping`), la conexión se da por muerta:
 * al perder la red, el navegador puede tardar minutos en avisar. */
const DEAD_MS = 10_000;
/** Margen antes de cerrar sin suscripciones: al navegar, la pantalla nueva reutiliza el socket. */
const CLOSE_MS = 1_000;
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;
/** Una conexión que dura esto se da por buena: el próximo corte empieza de nuevo la espera. */
const STABLE_MS = 10_000;
/** Por debajo del límite del worker, para no perder mensajes al volver a suscribirse a todo. */
const MESSAGES_PER_SECOND = MAX_MESSAGES_PER_SECOND - 5;
/** Lo que puede tardar en confirmarse un evento (30 s, TRD §7) y margen: los `id` que recordar. */
const SEEN_MS = 60_000;

/** La URL del socket: una ruta (`/ws`) es del mismo origen que la página. */
export function socketUrl(configured: string, origin: string): string {
  const url = new URL(configured, origin);
  if (url.protocol === "http:") url.protocol = "ws:";
  if (url.protocol === "https:") url.protocol = "wss:";
  return url.toString();
}

export interface Listener {
  /** Quiénes más ven el canal; `null` si no se sabe (sin conexión, o sin acceso ya). Pedirlo dice
   * también que esta pestaña lo está viendo. */
  presence?(users: PresentPerson[] | null): void;
  /** Un cambio en el canal, una sola vez. */
  event?(event: RealtimeEvent): void;
  /** No se sabe qué cambió: hay que recargar los datos del canal. `first`, porque acaba de empezar a
   * escuchar y algo pudo cambiar desde que se cargó la página. */
  resync?(first: boolean): void;
  /** Ya no se puede leer el canal. */
  lost?(): void;
}

export type Connection = "online" | "reconnecting" | "signedOut";

export interface Realtime {
  /** Escucha un canal; devuelve cómo dejarlo. */
  watch(channel: ChannelName, listener: Listener): () => void;
  connection(): Connection;
  onConnection(changed: () => void): () => void;
  /** Reintenta ya; con la sesión cerrada, si se ha vuelto a entrar. */
  reconnect(): void;
}

export interface RealtimeDeps {
  open: () => WebSocket;
  page: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  /** `window`: avisa al perder y recuperar la red. */
  network: Pick<EventTarget, "addEventListener" | "removeEventListener">;
  /** Si la sesión sigue viva; ante la duda (sin red), sí. */
  signedIn: () => Promise<boolean>;
  random?: () => number;
}

interface Cursor {
  id: string;
  createdAt: string;
}

interface ChannelState {
  listeners: Set<Listener>;
  /** Suscrito en el socket actual. */
  live: boolean;
  /** Ya se avisó alguna vez de recargarlo. */
  synced: boolean;
  /** Desde dónde se pide lo perdido. Mientras el worker no confirme la puesta al día (`subscribed`),
   * sigue siendo el de antes: si se corta a la mitad, lo que faltaba se vuelve a pedir. */
  cursor: Cursor | null;
  /** El evento más reciente recibido. */
  newest: Cursor | null;
  /** `id` ya recibidos, con su instante y su llegada (ms): uno antiguo que se entregó tarde también
   * puede repetirse. */
  seen: Map<string, { at: number; arrived: number }>;
  /** La última lista, para quien se apunta después. */
  users: PresentPerson[] | null;
}

const hasPresence = (channel: ChannelName) => {
  const kind = parseChannel(channel)?.kind;
  return kind === "board" || kind === "task";
};

export function createRealtime({
  open,
  page,
  network,
  signedIn,
  random = Math.random,
}: RealtimeDeps): Realtime {
  const channels = new Map<ChannelName, ChannelState>();
  const connectionListeners = new Set<() => void>();
  let connection: Connection = "online";
  let socket: WebSocket | null = null;
  let ready = false;
  let attempts = 0;
  let outbox: ClientMessage[] = [];
  let budget = MESSAGES_PER_SECOND;
  let ping: ReturnType<typeof setInterval> | undefined;
  let dead: ReturnType<typeof setTimeout> | undefined;
  let stable: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closing: ReturnType<typeof setTimeout> | undefined;

  const setConnection = (next: Connection) => {
    if (next === connection) return;
    connection = next;
    for (const changed of connectionListeners) changed();
  };

  const flush = () => {
    while (ready && budget > 0 && outbox.length > 0) {
      budget -= 1;
      setTimeout(() => {
        budget += 1;
        flush();
      }, 1_000);
      socket?.send(JSON.stringify(outbox.shift()));
    }
  };
  const send = (message: ClientMessage) => {
    if (!ready) return;
    outbox.push(message);
    flush();
  };

  const subscribe = (channel: ChannelName, { cursor }: ChannelState) =>
    send({
      t: "sub",
      channel,
      ...(cursor === null ? {} : { since: cursor.id, sinceAt: cursor.createdAt }),
    });
  const announce = (channel: ChannelName, state: ChannelState) => {
    if (!state.live || !hasPresence(channel)) return;
    if (![...state.listeners].some((listener) => listener.presence !== undefined)) return;
    const here = page.visibilityState === "visible" ? "here" : "away";
    send({ t: "presence", channel, state: here });
  };
  const publish = (state: ChannelState, users: PresentPerson[] | null) => {
    if (users === null && state.users === null) return;
    state.users = users;
    for (const listener of state.listeners) listener.presence?.(users);
  };

  /** Si no llega nada antes de `DEAD_MS`, la conexión se da por perdida. */
  const expectAnswer = () => {
    dead ??= setTimeout(() => lose(0), DEAD_MS);
  };
  const sendPing = () => {
    send({ t: "ping" });
    expectAnswer();
  };

  const onEvent = (state: ChannelState, event: RealtimeEvent) => {
    if (state.seen.has(event.id)) return;
    const at = Date.parse(event.createdAt);
    const arrived = Date.now();
    state.seen.set(event.id, { at, arrived });
    // Todos vienen en UTC y con el mismo formato: el orden del texto es el del tiempo.
    if (state.newest === null || event.createdAt >= state.newest.createdAt) {
      state.newest = { id: event.id, createdAt: event.createdAt };
    }
    if (state.live) state.cursor = state.newest;
    const newest = Date.parse(state.newest.createdAt);
    for (const [id, old] of state.seen) {
      if (old.at < newest - SEEN_MS && old.arrived < arrived - SEEN_MS) state.seen.delete(id);
    }
    for (const listener of state.listeners) listener.event?.(event);
  };

  const lost = (state: ChannelState) => {
    state.live = false;
    state.cursor = null;
    state.newest = null;
    state.seen.clear();
    publish(state, null);
    for (const listener of state.listeners) listener.lost?.();
  };

  const onMessage = (raw: unknown) => {
    clearTimeout(dead);
    dead = undefined;
    let json: unknown;
    try {
      json = JSON.parse(String(raw));
    } catch {
      return;
    }
    // Lo que no es del protocolo se ignora, y de lo que sí, los campos de más.
    const parsed = serverMessage.safeParse(json);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.t === "ready") {
      ready = true;
      setConnection("online");
      stable = setTimeout(() => (attempts = 0), STABLE_MS);
      for (const [channel, state] of channels) subscribe(channel, state);
      return;
    }
    const channel = "channel" in message ? message.channel : undefined;
    const state = channel === undefined ? undefined : channels.get(channel);
    if (channel === undefined || state === undefined) return;
    switch (message.t) {
      case "subscribed":
        state.live = true;
        state.cursor = state.newest;
        announce(channel, state);
        return;
      case "event":
        onEvent(state, message.event);
        return;
      case "resync": {
        const first = !state.synced;
        state.synced = true;
        for (const listener of state.listeners) listener.resync?.(first);
        return;
      }
      case "presence":
        publish(state, message.users);
        return;
      case "unsubscribed":
        if (message.reason === "access_lost") lost(state);
        return;
      case "error":
        if (message.code === "not_found") lost(state);
        else if (message.code === "rate_limited") {
          setTimeout(() => {
            if (channels.get(channel) !== state) return;
            if (state.live) announce(channel, state);
            else subscribe(channel, state);
          }, 1_000);
        }
        return;
      default:
    }
  };

  /** Olvida el socket actual, esté como esté; lo que aún llegue de él no cuenta. */
  const drop = () => {
    clearInterval(ping);
    clearTimeout(dead);
    clearTimeout(stable);
    dead = undefined;
    const last = socket;
    socket = null;
    ready = false;
    outbox = [];
    for (const state of channels.values()) {
      state.live = false;
      // Sin conexión no se sabe quién hay: mejor nadie que una lista vieja.
      publish(state, null);
    }
    return last;
  };

  const reconnectLater = () => {
    clearTimeout(retry);
    const wait = Math.min(FIRST_RETRY_MS * 2 ** attempts, MAX_RETRY_MS);
    attempts += 1;
    // Repartidas al azar, para que no vuelvan todas las pestañas a la vez al reiniciar el worker.
    retry = setTimeout(connect, wait * (0.5 + random() / 2));
  };

  /** Se perdió la conexión con alguien escuchando. */
  function lose(code: number) {
    // El navegador no distingue un handshake rechazado por la sesión de un fallo de red.
    const suspicious = !ready || code === CLOSE_CODES.credentialsRevoked;
    drop()?.close();
    if (channels.size === 0) return;
    setConnection("reconnecting");
    reconnectLater();
    if (!suspicious) return;
    void signedIn().then((alive) => {
      // Entretanto pudo volver, o irse todo el mundo.
      if (alive || ready || channels.size === 0) return;
      clearTimeout(retry);
      drop()?.close();
      setConnection("signedOut");
    });
  }

  function connect() {
    clearTimeout(retry);
    if (socket !== null || channels.size === 0) return;
    const opened = open();
    socket = opened;
    ping = setInterval(sendPing, PING_MS);
    expectAnswer();
    opened.addEventListener("message", (event) => {
      if (socket === opened) onMessage(event.data);
    });
    opened.addEventListener("close", (event) => {
      if (socket === opened) lose(event.code);
    });
  }

  /** Reintenta ya. Con la sesión cerrada, solo si se ha vuelto a entrar. */
  const wake = () => {
    if (connection !== "signedOut") {
      connect();
      return;
    }
    void signedIn().then((alive) => {
      if (alive && connection === "signedOut") connect();
    });
  };

  const onVisibility = () => {
    for (const [channel, state] of channels) announce(channel, state);
    if (page.visibilityState !== "visible") return;
    // Tras suspender el equipo el socket puede estar muerto, o la espera a medias.
    if (socket === null) wake();
    else if (ready) sendPing();
  };
  const onOffline = () => {
    if (socket !== null) lose(0);
  };
  const listen = (on: boolean) => {
    const change = on ? ("addEventListener" as const) : ("removeEventListener" as const);
    page[change]("visibilitychange", onVisibility);
    network[change]("online", wake);
    network[change]("offline", onOffline);
  };

  return {
    watch(channel, listener) {
      clearTimeout(closing);
      if (channels.size === 0) listen(true);
      const known = channels.get(channel);
      if (known === undefined) {
        const state: ChannelState = {
          listeners: new Set([listener]),
          live: false,
          synced: false,
          cursor: null,
          newest: null,
          seen: new Map(),
          users: null,
        };
        channels.set(channel, state);
        subscribe(channel, state);
      } else {
        const watched = [...known.listeners].some((other) => other.presence !== undefined);
        known.listeners.add(listener);
        if (known.users !== null) listener.presence?.(known.users);
        if (!watched) announce(channel, known);
        // Sus datos pueden ser de antes del último evento, que ya no se repetirá.
        if (known.live) listener.resync?.(true);
      }
      wake();
      return () => {
        const current = channels.get(channel);
        if (current === undefined || !current.listeners.delete(listener)) return;
        if (current.listeners.size > 0) return;
        channels.delete(channel);
        send({ t: "unsub", channel });
        if (channels.size > 0) return;
        listen(false);
        clearTimeout(retry);
        closing = setTimeout(() => {
          drop()?.close(1000);
          setConnection("online");
        }, CLOSE_MS);
      };
    },
    connection: () => connection,
    reconnect: wake,
    onConnection(changed) {
      connectionListeners.add(changed);
      return () => connectionListeners.delete(changed);
    },
  };
}
