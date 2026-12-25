// Protocolo del WebSocket (TRD §8), validado con Zod en ambos lados: el worker con `clientMessage`,
// la web con `serverMessage`.
import { z } from "zod";

/** Tamaño máximo de un mensaje de texto del cliente. */
export const MAX_CLIENT_MESSAGE_BYTES = 64 * 1024;
/** Canales abiertos a la vez por socket. */
export const MAX_CHANNELS = 50;
/** Sockets abiertos a la vez por cuenta: uno por pestaña y uno por `board watch`. */
export const MAX_SOCKETS_PER_ACCOUNT = 50;
/** Mensajes por segundo y socket; admite esa misma cantidad de golpe. */
export const MAX_MESSAGES_PER_SECOND = 20;
/** Eventos que se reenvían como mucho al reconectar; con más, el cliente recarga el canal. */
export const REPLAY_LIMIT = 200;
/** Lo que un socket sin cookie tiene para mandar `auth`. */
export const AUTH_TIMEOUT_MS = 5_000;
/** Sin un `ping` en este tiempo, el worker cierra el socket. */
export const IDLE_TIMEOUT_MS = 60_000;

const LOWER_UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const CHANNEL = new RegExp(`^(ws|project|board|task|user):(${LOWER_UUID})$`);

/** Nombre de canal: tipo e id en minúsculas, la misma clave con la que el worker los registra. */
export const channelName = z.string().max(64).regex(CHANNEL);
export type ChannelName = z.infer<typeof channelName>;

export type ChannelKind = "ws" | "project" | "board" | "task" | "user";
export interface Channel {
  kind: ChannelKind;
  id: string;
}

/** El canal de un nombre ya validado; `null` si no tiene la forma. */
export function parseChannel(name: string): Channel | null {
  const match = CHANNEL.exec(name);
  if (match === null) return null;
  const [, kind, id] = match as unknown as [string, ChannelKind, string];
  return { kind, id };
}

export const wsChannel = (workspaceId: string): ChannelName => `ws:${workspaceId}`;
export const projectChannel = (projectId: string): ChannelName => `project:${projectId}`;
export const boardChannel = (boardId: string): ChannelName => `board:${boardId}`;
export const taskChannel = (taskId: string): ChannelName => `task:${taskId}`;
export const userChannel = (userId: string): ChannelName => `user:${userId}`;

export const clientMessage = z.discriminatedUnion("t", [
  /** El primer mensaje de un socket sin cookie (el CLI), y solo ese. */
  z.strictObject({ t: z.literal("auth"), token: z.string().max(200) }),
  z.strictObject({
    t: z.literal("sub"),
    channel: channelName,
    /** Id del último evento recibido en el canal y su `created_at` (reconexión, TRD §8). */
    since: z.uuid().optional(),
    sinceAt: z.iso.datetime({ offset: true }).optional(),
  }),
  z.strictObject({ t: z.literal("unsub"), channel: channelName }),
  // Sin `strict`: un `userId` de más se ignora, porque quién es sale siempre del socket.
  z.object({
    t: z.literal("presence"),
    channel: channelName,
    /** `here`: lo está viendo. `away`: ya no (la pestaña quedó oculta). */
    state: z.enum(["here", "away"]),
  }),
  z.strictObject({ t: z.literal("ping") }),
]);
export type ClientMessage = z.infer<typeof clientMessage>;

/** Evento tal como sale por el socket: el sobre (`id`, `seq`, `createdAt`) y lo que el canal puede
 * ver. Toda proyección conserva el sobre, para que el cliente avance su cursor y descarte
 * repeticiones (D23). */
export const realtimeEvent = z.looseObject({
  id: z.uuid(),
  seq: z.number().int(),
  createdAt: z.iso.datetime({ offset: true }),
  type: z.string(),
});
export type RealtimeEvent = z.infer<typeof realtimeEvent>;

/** Lo público de quien está viendo un tablero o una tarea. */
export const presentPerson = z.object({
  userId: z.uuid(),
  name: z.string(),
  handle: z.string(),
  image: z.string().nullable(),
});
export type PresentPerson = z.infer<typeof presentPerson>;

export const ERROR_CODES = ["not_found", "rate_limited", "invalid"] as const;

/** La web ignora los campos de más: un worker más nuevo que la página no la deja sin eventos. */
export const serverMessage = z.discriminatedUnion("t", [
  z.object({ t: z.literal("ready") }),
  z.object({ t: z.literal("subscribed"), channel: channelName }),
  z.object({
    t: z.literal("unsubscribed"),
    channel: channelName,
    reason: z.literal("access_lost").optional(),
  }),
  z.object({ t: z.literal("event"), channel: channelName, event: realtimeEvent }),
  /** Quiénes más lo están viendo, sin quien lo recibe. */
  z.object({
    t: z.literal("presence"),
    channel: channelName,
    users: z.array(presentPerson),
  }),
  z.object({ t: z.literal("pong") }),
  z.object({ t: z.literal("resync"), channel: channelName }),
  z.object({
    t: z.literal("error"),
    code: z.enum(ERROR_CODES),
    channel: channelName.optional(),
  }),
]);
export type ServerMessage = z.infer<typeof serverMessage>;

/** Códigos de cierre propios (4000–4999). */
export const CLOSE_CODES = {
  /** La sesión (o el token) se revocó o caducó. */
  credentialsRevoked: 4001,
  /** Sin `ping` durante `IDLE_TIMEOUT_MS`. */
  idle: 4002,
} as const;
