// Presencia (TRD §8): quién está viendo un tablero o una tarea. Vive en memoria, en los propios
// sockets (`viewing`), así que se va con ellos y al reiniciar el worker. La persona es siempre la de
// la sesión del socket. Cada cambio en un canal manda a sus suscriptores la lista entera, sin quien la
// recibe; los que llegan juntos salen en un solo mensaje.
import { channelPeople, type Db } from "@foco/core";
import { parseChannel } from "@foco/core/realtime-protocol";
import type { Hub } from "./hub";

/** Espera para juntar cambios (quien recarga la página, un grupo que entra a la vez). */
const GATHER_MS = 100;

export function hasPresence(channel: string): boolean {
  const kind = parseChannel(channel)?.kind;
  return kind === "board" || kind === "task";
}

export interface Presence {
  /** Cambió quién ve el canal, o se suscribió alguien: manda la lista a sus suscriptores. Solo los
   * tableros y las tareas tienen presencia. */
  changed(channel: string): void;
  stop(): void;
}

export function createPresence(ctx: {
  db: Db;
  hub: () => Hub;
  /** La misma compuerta que los eventos: nada sale con LISTEN caído sin revalidar (delivery.ts). */
  gateOpen: () => Promise<number>;
  epoch: () => number;
  onError: (error: unknown) => void;
}): Presence {
  const waiting = new Map<string, ReturnType<typeof setTimeout>>();
  const sending = new Set<string>();
  const again = new Set<string>();
  let stopped = false;

  const send = async (channel: string) => {
    for (;;) {
      const epoch = await ctx.gateOpen();
      const userIds = [
        ...new Set(
          ctx
            .hub()
            .subscribers(channel)
            .map((ws) => ws.data.userId),
        ),
      ];
      if (userIds.length === 0) return;
      const people = await channelPeople(ctx.db, { channel, userIds });
      if (ctx.epoch() !== epoch) continue;
      // Quién sigue ahí se mira al enviar, no antes de preguntar.
      const subscribers = ctx.hub().subscribers(channel);
      const here = new Set(
        subscribers.filter((ws) => ws.data.viewing.has(channel)).map((ws) => ws.data.userId),
      );
      const readers = new Set(people.map((person) => person.userId));
      const viewers = people.filter((person) => here.has(person.userId));
      for (const ws of subscribers) {
        if (!readers.has(ws.data.userId)) continue;
        const users = viewers.filter((person) => person.userId !== ws.data.userId);
        ctx.hub().send(ws, { t: "presence", channel, users });
      }
      return;
    }
  };

  const run = async (channel: string) => {
    // De uno en uno por canal: una lista vieja nunca llega después de otra nueva.
    if (sending.has(channel)) {
      again.add(channel);
      return;
    }
    sending.add(channel);
    try {
      await send(channel);
    } catch (error) {
      if (!stopped) ctx.onError(error);
    } finally {
      sending.delete(channel);
      if (again.delete(channel)) presence.changed(channel);
    }
  };

  const presence: Presence = {
    changed(channel) {
      if (stopped || waiting.has(channel) || !hasPresence(channel)) return;
      waiting.set(
        channel,
        setTimeout(() => {
          waiting.delete(channel);
          void run(channel);
        }, GATHER_MS),
      );
    },
    stop() {
      stopped = true;
      for (const timer of waiting.values()) clearTimeout(timer);
      waiting.clear();
    },
  };
  return presence;
}
