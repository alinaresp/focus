// Escuchar un canal del WebSocket con un token (TRD §8): `auth` primero, `sub` desde el último evento
// recibido, `ping` para que el worker no lo cierre y, si se corta, otra vez con espera creciente.
import {
  CLOSE_CODES,
  type ChannelName,
  serverMessage,
  type ServerMessage,
} from "@foco/core/realtime-protocol";
import { CliError, EXIT, tokenInvalid } from "./errors";
import type { Io } from "./io";

const PING_MS = 25_000;
/** Sin respuesta en este tiempo, al abrir o a un `ping`, la conexión se da por muerta. */
const DEAD_MS = 10_000;
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;
/** Ids recordados para descartar repeticiones (D23). */
const MAX_SEEN = 2_000;

export interface ChannelListener {
  /** Algo cambió: hay que volver a leer. */
  changed(): void;
  /** Se perdió la conexión, o ya se está al día. */
  online(yes: boolean): void;
}

/** Escucha hasta que `signal` lo corta; se rechaza si no tiene sentido seguir intentándolo. */
export async function listenTo(
  io: Io,
  target: { url: string; token: string; channel: ChannelName },
  listener: ChannelListener,
  signal: AbortSignal,
): Promise<void> {
  const { url, token, channel } = target;
  const address = `${url.replace(/^http/, "ws")}/ws`;
  const seen = new Set<string>();
  /** Desde dónde se pide lo perdido; avanza solo con la puesta al día confirmada (`subscribed`). */
  type Cursor = { since: string; sinceAt: string };
  let cursor = null as Cursor | null;
  let newest = null as Cursor | null;
  let retryMs = FIRST_RETRY_MS;

  const connect = () =>
    new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(address);
      let live = false;
      let ping: ReturnType<typeof setInterval> | undefined;
      let dead: ReturnType<typeof setTimeout> | undefined;
      const finish = (error?: CliError) => {
        clearInterval(ping);
        clearTimeout(dead);
        signal.removeEventListener("abort", abort);
        socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
        socket.close(1000);
        if (error === undefined) resolve();
        else reject(error);
      };
      const abort = () => finish();
      signal.addEventListener("abort", abort);
      const send = (message: object) => socket.send(JSON.stringify(message));
      const expect = () => {
        dead ??= setTimeout(() => finish(), DEAD_MS);
      };
      expect();

      const take = (message: ServerMessage) => {
        switch (message.t) {
          case "ready":
            send({ t: "sub", channel, ...cursor });
            ping = setInterval(() => {
              send({ t: "ping" });
              expect();
            }, PING_MS);
            return;
          case "event": {
            if (message.channel !== channel) return;
            const { id, createdAt } = message.event;
            newest = { since: id, sinceAt: createdAt };
            if (live) cursor = newest;
            if (seen.has(id)) return;
            seen.add(id);
            if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value!);
            listener.changed();
            return;
          }
          case "resync":
            cursor = newest = null;
            listener.changed();
            return;
          case "subscribed":
            live = true;
            cursor = newest;
            retryMs = FIRST_RETRY_MS;
            listener.online(true);
            return;
          case "unsubscribed":
            finish(lost());
            return;
          case "error":
            if (message.code === "not_found") finish(lost());
            else if (message.code === "rate_limited") finish();
        }
      };

      socket.onopen = () => send({ t: "auth", token });
      socket.onmessage = ({ data }) => {
        clearTimeout(dead);
        dead = undefined;
        let parsed: unknown;
        try {
          parsed = JSON.parse(String(data));
        } catch {
          return;
        }
        const message = serverMessage.safeParse(parsed);
        if (message.success) take(message.data);
      };
      socket.onclose = ({ code }) =>
        finish(code === CLOSE_CODES.credentialsRevoked ? tokenInvalid(url) : undefined);
    });

  while (!signal.aborted) {
    await connect();
    if (signal.aborted) return;
    listener.online(false);
    await io.sleep(retryMs, signal);
    retryMs = Math.min(MAX_RETRY_MS, retryMs * 2);
  }
}

const lost = () =>
  new CliError(EXIT.notFound, "No existe el tablero o ya no tienes acceso.", "not_found");
