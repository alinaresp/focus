// Recomprobar suscripciones abiertas (TRD §8, «Pérdida de acceso»): ante un evento que quita acceso,
// al arrancar el worker y al recuperar su conexión LISTEN. Un número fijo de consultas para todas:
// devuelve las que ya no se pueden leer, para que el worker les envíe `unsubscribed`. `user:<id>` no
// se pierde por eventos: lo cierra la revocación de la sesión (4001).
import { loadReadAccess } from "../../auth/read-access";
import { parseChannel } from "../../realtime/protocol";
import { resolveChannels } from "../../realtime/resolve";
import { readUseCase } from "../define";

export interface Subscription {
  userId: string;
  channel: string;
}

export const recheckSubscriptions = readUseCase(
  "realtime.recheckSubscriptions",
  async (tx, input: { subscriptions: readonly Subscription[] }): Promise<Subscription[]> => {
    const { subscriptions } = input;
    const resources = await resolveChannels(
      tx,
      subscriptions.map((sub) => sub.channel),
    );
    const access = await loadReadAccess(
      tx,
      subscriptions.map((sub) => sub.userId),
      [...resources.values()].map((resource) => resource.workspaceId),
    );
    return subscriptions.filter((sub) => {
      const channel = parseChannel(sub.channel);
      if (channel?.kind === "user") return channel.id !== sub.userId;
      const resource = resources.get(sub.channel);
      return resource === undefined || !access.reads(sub.userId, resource);
    });
  },
);
