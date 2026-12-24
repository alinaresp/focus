// Mensajes del cliente (TRD §8), validados con el protocolo de `core`. Un marco binario, un JSON roto
// o un mensaje que no es del protocolo cierran el socket. Al llegar (`receive`) se cuentan y se
// validan; lo que pasa se trata en orden (`handleMessage`).
import {
  type Actor,
  authorizeSubscription,
  NotFound,
  recheckSubscriptions,
  replayEvents,
} from "@foco/core";
import {
  type ClientMessage,
  clientMessage,
  CLOSE_CODES,
  MAX_CHANNELS,
  type ServerMessage,
} from "@foco/core/realtime-protocol";
import { type DeliveryContext, sendEvent } from "./delivery";
import type { Hub, Socket } from "./hub";
import { isIdle, takeMessage } from "./limits";
import { hasPresence } from "./presence";

const CLOSE_UNSUPPORTED = 1003;
export const CLOSE_POLICY = 1008;

function parse(raw: string): ClientMessage | null {
  try {
    const parsed = clientMessage.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Un mensaje recién llegado: el que hay que tratar, o `null` si ya se resolvió aquí. */
export function receive(
  hub: Hub,
  ws: Socket,
  raw: string | Buffer,
  nowMs = Date.now(),
): ClientMessage | null {
  // Ya se cerró: lo que quedara en camino no cuenta.
  if (!hub.has(ws)) return null;
  const close = (code: number, reason: string) => {
    hub.remove(ws);
    ws.close(code, reason);
    return null;
  };
  if (typeof raw !== "string") return close(CLOSE_UNSUPPORTED, "binary");
  // Un ping que llega tarde, antes del repaso de cada segundo, no revive el socket.
  if (isIdle(ws.data.limits, nowMs)) return close(CLOSE_CODES.idle, "idle");
  const turn = takeMessage(ws.data.limits, nowMs);
  if (turn === "close") return close(CLOSE_POLICY, "rate");
  const message = parse(raw);
  if (message === null) return close(CLOSE_POLICY, "invalid");
  // `auth` es el primer mensaje de un socket sin cookie, y ningún otro.
  const { awaitingAuth } = ws.data;
  if ((awaitingAuth !== null) !== (message.t === "auth")) return close(CLOSE_POLICY, "auth");
  if (awaitingAuth !== null) {
    // Aunque el temporizador se retrase, fuera de plazo no vale.
    if (nowMs >= awaitingAuth.untilMs) return close(CLOSE_POLICY, "auth");
    clearTimeout(awaitingAuth.timer);
  }
  ws.data.awaitingAuth = null;
  if (turn === "reject") {
    const refusal: ServerMessage = { t: "error", code: "rate_limited" };
    hub.send(ws, "channel" in message ? { ...refusal, channel: message.channel } : refusal);
    return null;
  }
  if (message.t === "ping") ws.data.limits.lastPingMs = nowMs;
  return message;
}

/** Lo que se perdió desde `since`. Como en vivo, se decide y se envía en una misma época de la
 * compuerta. Lo que se entregue entretanto por el canal puede llegar dos veces: el cliente descarta
 * los `id` repetidos (D23). */
async function catchUp(
  ctx: DeliveryContext,
  ws: Socket,
  { channel, since, sinceAt }: { channel: string; since: string; sinceAt?: string | undefined },
): Promise<void> {
  for (;;) {
    const epoch = await ctx.gateOpen();
    const found = await replayEvents(ctx.db, {
      userId: ws.data.userId,
      scopes: ws.data.scopes,
      channel,
      since,
      sinceAt,
    });
    if (ctx.epoch() !== epoch) continue;
    // Una baja procesada entretanto ya lo quitó y avisó.
    if (!ws.data.channels.has(channel)) return;
    if (found.kind === "lost") return ctx.hub.unsubscribe(ws, channel, "lost");
    for (const event of found.events) sendEvent(ctx.hub, ws, channel, event);
    if (found.resync) ctx.hub.send(ws, { t: "resync", channel });
    return;
  }
}

/** Quién está al otro lado: su sesión, o su token con los scopes que tiene. */
function actorOf({ userId, credentialId, scopes }: Socket["data"]): Actor {
  if (scopes === null || credentialId === null) {
    return { via: "session", userId, activeWorkspaceId: null };
  }
  return {
    via: "token",
    userId,
    activeWorkspaceId: null,
    scopes,
    tokenId: credentialId,
    client: "cli",
  };
}

export async function handleMessage(
  ctx: DeliveryContext,
  ws: Socket,
  message: Exclude<ClientMessage, { t: "auth" }>,
): Promise<void> {
  switch (message.t) {
    case "presence": {
      const { channel } = message;
      if (!hasPresence(channel)) {
        ctx.hub.send(ws, { t: "error", code: "invalid", channel });
      } else if (!ws.data.channels.has(channel)) {
        ctx.hub.send(ws, { t: "error", code: "not_found", channel });
      } else ctx.hub.setViewing(ws, channel, message.state === "here");
      return;
    }
    case "ping":
      ctx.hub.send(ws, { t: "pong" });
      return;
    case "unsub":
      ctx.hub.unsubscribe(ws, message.channel, "requested");
      return;
    case "sub": {
      const { channel } = message;
      // Los mensajes van de uno en uno: nadie añade otro canal entre esta cuenta y el registro.
      if (!ws.data.channels.has(channel) && ws.data.channels.size >= MAX_CHANNELS) {
        ctx.hub.send(ws, { t: "error", code: "rate_limited", channel });
        return;
      }
      try {
        await authorizeSubscription(ctx.db, {
          actor: actorOf(ws.data),
          channel,
        });
      } catch (error) {
        if (error instanceof NotFound) {
          ctx.hub.send(ws, { t: "error", code: "not_found", channel });
          return;
        }
        throw error;
      }
      ctx.hub.subscribe(ws, channel);
      // Segunda comprobación, ya registrada: una baja confirmada entre la primera y el registro no
      // la vio la recomprobación de su evento; esta sí. Las posteriores ya la encuentran registrada.
      const [lost] = await recheckSubscriptions(ctx.db, {
        subscriptions: [{ userId: ws.data.userId, channel }],
      });
      if (lost !== undefined) {
        ctx.hub.unsubscribe(ws, channel, "silent");
        ctx.hub.send(ws, { t: "error", code: "not_found", channel });
        return;
      }
      // Una baja procesada entretanto ya lo quitó (y avisó con `unsubscribed`): no se confirma.
      if (!ws.data.channels.has(channel)) return;
      // Sin `since` no se sabe desde cuándo son los datos que tiene: los recarga.
      if (message.since === undefined) ctx.hub.send(ws, { t: "resync", channel });
      else await catchUp(ctx, ws, { ...message, since: message.since });
      // Al final: le dice al cliente que ya tiene todo lo anterior y puede avanzar su cursor.
      if (ws.data.channels.has(channel)) ctx.hub.send(ws, { t: "subscribed", channel });
      return;
    }
  }
}
