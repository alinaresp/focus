// Protocolo del WebSocket (TRD §8), validado con Zod en ambos lados: el worker con `clientMessage`,
// la web con `serverMessage`. La presencia llega en F1-T20 y el mensaje `auth` de los tokens, en F2.
import { z } from "zod";

/** Tamaño máximo de un mensaje de texto del cliente. */
export const MAX_CLIENT_MESSAGE_BYTES = 64 * 1024;
/** Canales abiertos a la vez por socket. */
export const MAX_CHANNELS = 50;
/** Mensajes por segundo y socket; admite esa misma cantidad de golpe. */
export const MAX_MESSAGES_PER_SECOND = 20;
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
  z.strictObject({
    t: z.literal("sub"),
    channel: channelName,
    /** Id del último evento recibido en el canal y su `created_at` (reconexión, TRD §8). */
    since: z.uuid().optional(),
    sinceAt: z.iso.datetime({ offset: true }).optional(),
  }),
  z.strictObject({ t: z.literal("unsub"), channel: channelName }),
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

export const ERROR_CODES = ["not_found", "rate_limited", "invalid"] as const;

export const serverMessage = z.discriminatedUnion("t", [
  z.strictObject({ t: z.literal("ready") }),
  z.strictObject({ t: z.literal("subscribed"), channel: channelName }),
  z.strictObject({
    t: z.literal("unsubscribed"),
    channel: channelName,
    reason: z.literal("access_lost").optional(),
  }),
  z.strictObject({ t: z.literal("event"), channel: channelName, event: realtimeEvent }),
  z.strictObject({ t: z.literal("pong") }),
  z.strictObject({ t: z.literal("resync"), channel: channelName }),
  z.strictObject({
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
