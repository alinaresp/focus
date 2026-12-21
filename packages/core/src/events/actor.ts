// Del actor de un caso de uso (`can()`) al actor que queda en el evento (TRD §5).
import type { Actor } from "../auth/can";
import type { EventActor } from "./emit";

export function eventActor(actor: Actor): EventActor {
  switch (actor.via) {
    case "session":
      return { userId: actor.userId, client: "web" };
    case "token":
      return {
        userId: actor.userId,
        client: actor.client,
        tokenId: actor.tokenId,
        ...(actor.clientLabel === undefined ? {} : { clientLabel: actor.clientLabel }),
      };
    case "system":
      return { userId: null, client: "system" };
    case "automation":
      return { userId: actor.userId, client: "automation" };
  }
}
