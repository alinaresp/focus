// Por qué canales pasa cada evento (TRD §8) y qué eventos cambian el acceso de alguien. En F0 solo
// hay canales `ws:` y `user:`; los de proyecto, tablero y tarea llegan en F1-T19.
import type { StoredEvent } from "../events/outbox";
import { type ChannelName, userChannel, wsChannel } from "./protocol";

/** Canales que contienen el evento: el del workspace y, para `workspace.deleted`, el `user:` de
 * cada cuenta que era miembro (el evento ya no tiene workspace). */
export function eventChannels(event: StoredEvent): ChannelName[] {
  if (event.type === "workspace.deleted") return event.payload.memberIds.map(userChannel);
  return event.workspaceId === null ? [] : [wsChannel(event.workspaceId)];
}

/** Cuentas cuyas suscripciones hay que recomprobar antes de entregar este evento o cualquier otro
 * posterior (TRD §8, «Pérdida de acceso»). */
export function accessLossAccounts(event: StoredEvent): string[] {
  switch (event.type) {
    case "member.removed":
    case "member.role_changed":
      return [event.payload.userId];
    case "workspace.deleted":
      return event.payload.memberIds;
    default:
      return [];
  }
}
