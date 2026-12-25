// Entrega de un evento del outbox por los sockets (TRD §8). Antes de nada, si el evento quita acceso
// a alguien, se recomprueban sus suscripciones; después, por cada canal del evento, `core` decide a
// quién de los suscritos llega y en qué forma, con el estado de hoy.
import {
  accessLossAccounts,
  type Db,
  eventChannels,
  eventForScopes,
  filterRecipients,
  recheckSubscriptions,
  relatedTaskChannels,
  type Outcome,
  type StoredEvent,
} from "@foco/core";
import type { RealtimeEvent } from "@foco/core/realtime-protocol";
import type { Hub, Socket } from "./hub";

/** El único sitio por el que sale un evento: en la forma que dejan los scopes de ese socket. */
export function sendEvent(hub: Hub, ws: Socket, channel: string, event: RealtimeEvent): void {
  const seen = eventForScopes(channel, event, ws.data.scopes);
  if (seen !== null) hub.send(ws, { t: "event", channel, event: seen });
}

/** Recomprueba las suscripciones de estos sockets y da de baja las que ya no se pueden leer. */
export async function recheck(ctx: { db: Db; hub: Hub }, sockets: readonly Socket[]) {
  const unique = new Map<string, { userId: string; channel: string }>();
  for (const ws of sockets) {
    for (const channel of ws.data.channels) {
      unique.set(`${ws.data.userId} ${channel}`, { userId: ws.data.userId, channel });
    }
  }
  if (unique.size === 0) return;
  const lost = await recheckSubscriptions(ctx.db, { subscriptions: [...unique.values()] });
  for (const { userId, channel } of lost) {
    for (const ws of ctx.hub.subscribers(channel)) {
      if (ws.data.userId === userId) ctx.hub.unsubscribe(ws, channel, "lost");
    }
  }
}

export interface DeliveryContext {
  db: Db;
  hub: Hub;
  /** Espera a que la compuerta de entrega esté abierta y devuelve su época: si cambia antes de
   * enviar, se perdió LISTEN entretanto y lo decidido ya no vale. */
  gateOpen: () => Promise<number>;
  epoch: () => number;
}

export async function deliver(ctx: DeliveryContext, event: StoredEvent): Promise<void> {
  const affected = accessLossAccounts(event);
  if (affected.length > 0) {
    await recheck(ctx, affected === "everyone" ? ctx.hub.all() : ctx.hub.socketsOf(affected));
  }

  const related = await relatedTaskChannels(ctx.db, { event, open: ctx.hub.openChannels() });
  const channels = [...eventChannels(event), ...related];
  for (const channel of channels) {
    // Decidir y enviar dentro de la misma época abierta de la compuerta; si se cerró mientras
    // `core` decidía, se vuelve a decidir tras la puesta al día (un rol pudo cambiar).
    let decided: { subscribers: Socket[]; outcomes: Map<string, Outcome> } | null = null;
    while (decided === null) {
      const epoch = await ctx.gateOpen();
      const subscribers = ctx.hub.subscribers(channel);
      if (subscribers.length === 0) break;
      const userIds = [...new Set(subscribers.map((ws) => ws.data.userId))];
      const outcomes = await filterRecipients(ctx.db, { event, channel, userIds });
      if (ctx.epoch() === epoch) decided = { subscribers, outcomes };
    }
    if (decided === null) continue;
    const { subscribers, outcomes } = decided;
    for (const ws of subscribers) {
      // Pudo darse de baja mientras `core` decidía.
      if (!ws.data.channels.has(channel)) continue;
      const outcome = outcomes.get(ws.data.userId);
      if (outcome?.kind === "event") sendEvent(ctx.hub, ws, channel, outcome.event);
      else if (outcome?.kind === "lost") ctx.hub.unsubscribe(ws, channel, "lost");
    }
  }
}
