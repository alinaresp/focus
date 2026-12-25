// Sockets abiertos del worker, por canal y por credencial (TRD §8). No usa el pub/sub de Bun: cada
// evento se filtra destinatario a destinatario en `core` antes de enviarlo.
import type { ServerWebSocket } from "bun";
import { CLOSE_CODES, type ServerMessage } from "@foco/core/realtime-protocol";
import type { Scope } from "@foco/core";
import { MAX_BUFFERED_BYTES, type SocketLimits } from "./limits";

export interface SocketData {
  /** La sesión de su cookie o su token; `null` mientras espera el mensaje `auth`. */
  credentialId: string | null;
  /** Vacío mientras espera `auth`. */
  userId: string;
  /** Los del token; `null` en una sesión, que no tiene. */
  scopes: readonly Scope[] | null;
  /** Plazo para mandar `auth`; mientras corre, no se admite otra cosa. */
  awaitingAuth: { timer: ReturnType<typeof setTimeout>; untilMs: number } | null;
  /** De dónde viene, para contar los tokens que no valen. */
  ip: string;
  /** Caducidad de la credencial (ms desde la época), al día tras cada barrido. */
  expiresAtMs: number;
  channels: Set<string>;
  /** Canales suscritos que está viendo (presencia). */
  viewing: Set<string>;
  expiry: ReturnType<typeof setTimeout> | null;
  /** Mensajes del cliente, uno tras otro: un `unsub` no se adelanta al `sub` que lo precede. */
  queue: Promise<void>;
  /** Se descartó un mensaje con la caducidad vencida; si la sesión sigue viva, toca `resync`. */
  missed: boolean;
  /** Mensajes que no son eventos retenidos por esa caducidad: salen, en orden, si se renueva. */
  held: ServerMessage[];
  limits: SocketLimits;
}

export type Socket = ServerWebSocket<SocketData>;

/** Que vuelva a conectar más tarde: demasiados sockets de su cuenta o demasiados tokens que no valen
 * desde su IP. */
export const CLOSE_TRY_AGAIN = 1013;

export interface Hub {
  add(ws: Socket): void;
  /** Registra la credencial que acaba de presentar un socket ya añadido. */
  identify(ws: Socket): void;
  remove(ws: Socket): void;
  has(ws: Socket): boolean;
  subscribe(ws: Socket, channel: string): void;
  /** Marca si ve el canal, al que está suscrito. */
  setViewing(ws: Socket, channel: string, viewing: boolean): void;
  /** Da de baja el canal; con `lost`, avisa al cliente de que perdió el acceso. */
  unsubscribe(ws: Socket, channel: string, reason: "requested" | "lost" | "silent"): void;
  subscribers(channel: string): Socket[];
  /** Los canales con alguien suscrito. */
  openChannels(): string[];
  socketsOf(userIds: readonly string[]): Socket[];
  /** Cuántos sockets tiene abiertos la cuenta, con cualquier credencial. */
  countOf(userId: string): number;
  all(): Socket[];
  credentialIds(): string[];
  socketsOfCredential(credentialId: string): Socket[];
  /** Envía si el socket sigue abierto y su credencial no ha caducado. Un cliente tan lento que
   * pasa del tope de lo que se le guarda se corta: reconectará y recargará. */
  send(ws: Socket, message: ServerMessage): boolean;
  /** Cierra con 4001 todos los sockets de una credencial revocada o caducada. */
  closeCredential(credentialId: string): void;
}

export function createHub(
  onExpired: (ws: Socket) => void,
  /** Cambió quién ve el canal, o hay un suscriptor nuevo que aún no lo sabe. */
  onViewers: (channel: string) => void = () => undefined,
): Hub {
  const sockets = new Set<Socket>();
  const byChannel = new Map<string, Set<Socket>>();
  const byCredential = new Map<string, Set<Socket>>();
  const byAccount = new Map<string, Set<Socket>>();

  const addTo = (map: Map<string, Set<Socket>>, key: string, ws: Socket) => {
    const set = map.get(key) ?? new Set<Socket>();
    set.add(ws);
    map.set(key, set);
  };
  const removeFrom = (map: Map<string, Set<Socket>>, key: string, ws: Socket) => {
    const set = map.get(key);
    set?.delete(ws);
    if (set?.size === 0) map.delete(key);
  };

  const hub: Hub = {
    add(ws) {
      sockets.add(ws);
      hub.identify(ws);
    },
    identify(ws) {
      if (ws.data.credentialId === null) return;
      addTo(byCredential, ws.data.credentialId, ws);
      addTo(byAccount, ws.data.userId, ws);
    },
    has: (ws) => sockets.has(ws),
    remove(ws) {
      sockets.delete(ws);
      if (ws.data.credentialId !== null) {
        removeFrom(byCredential, ws.data.credentialId, ws);
        removeFrom(byAccount, ws.data.userId, ws);
      }
      for (const channel of ws.data.channels) removeFrom(byChannel, channel, ws);
      ws.data.channels.clear();
      const viewed = [...ws.data.viewing];
      ws.data.viewing.clear();
      for (const channel of viewed) onViewers(channel);
      if (ws.data.expiry !== null) clearTimeout(ws.data.expiry);
      ws.data.expiry = null;
      if (ws.data.awaitingAuth !== null) clearTimeout(ws.data.awaitingAuth.timer);
      ws.data.awaitingAuth = null;
    },
    subscribe(ws, channel) {
      if (!sockets.has(ws)) return;
      ws.data.channels.add(channel);
      addTo(byChannel, channel, ws);
      onViewers(channel);
    },
    setViewing(ws, channel, viewing) {
      if (!ws.data.channels.has(channel) || ws.data.viewing.has(channel) === viewing) return;
      if (viewing) ws.data.viewing.add(channel);
      else ws.data.viewing.delete(channel);
      onViewers(channel);
    },
    unsubscribe(ws, channel, reason) {
      const had = ws.data.channels.delete(channel);
      removeFrom(byChannel, channel, ws);
      if (ws.data.viewing.delete(channel)) onViewers(channel);
      if (reason === "requested") hub.send(ws, { t: "unsubscribed", channel });
      else if (had && reason === "lost") {
        hub.send(ws, { t: "unsubscribed", channel, reason: "access_lost" });
      }
    },
    subscribers: (channel) => [...(byChannel.get(channel) ?? [])],
    openChannels: () => [...byChannel.keys()],
    socketsOf: (userIds) =>
      [...new Set(userIds)].flatMap((userId) => [...(byAccount.get(userId) ?? [])]),
    countOf: (userId) => byAccount.get(userId)?.size ?? 0,
    all: () => [...sockets],
    credentialIds: () => [...byCredential.keys()],
    socketsOfCredential: (credentialId) => [...(byCredential.get(credentialId) ?? [])],
    send(ws, message) {
      if (!sockets.has(ws)) return false;
      // Por si el temporizador de caducidad se retrasa: nada sale con la credencial caducada.
      if (Date.now() >= ws.data.expiresAtMs) {
        // Un evento perdido se repara con `resync`; una respuesta se guarda para enviarla tal cual.
        if (message.t === "event") ws.data.missed = true;
        else ws.data.held.push(message);
        onExpired(ws);
        return false;
      }
      // 0: Bun lo descartó. -1: lo guarda, porque el cliente no lee; el que cruza el tope también entra.
      const sent = ws.send(JSON.stringify(message));
      if (sent === 0 || (sent === -1 && ws.getBufferedAmount() > MAX_BUFFERED_BYTES)) {
        hub.remove(ws);
        // Sin mensaje de cierre: iría detrás de todo lo que no lee, y lo guardado seguiría ocupando.
        ws.terminate();
        return false;
      }
      return true;
    },
    closeCredential(credentialId) {
      for (const ws of hub.socketsOfCredential(credentialId)) {
        hub.remove(ws);
        ws.close(CLOSE_CODES.credentialsRevoked, "credentials");
      }
    },
  };
  return hub;
}
