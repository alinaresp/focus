// Mensajes del cliente (TRD §8), validados con el protocolo de `core`. Un marco binario, un JSON
// roto o un mensaje que no es del protocolo cierran el socket. Los límites de canales y de
// frecuencia llegan en F1-T19; la presencia también.
import { authorizeSubscription, type Db, NotFound, recheckSubscriptions } from "@foco/core";
import { clientMessage } from "@foco/core/realtime-protocol";
import type { Hub, Socket } from "./hub";

const CLOSE_UNSUPPORTED = 1003;
const CLOSE_POLICY = 1008;

export async function handleMessage(
  ctx: { db: Db; hub: Hub },
  ws: Socket,
  raw: string | Buffer,
): Promise<void> {
  if (typeof raw !== "string") {
    ws.close(CLOSE_UNSUPPORTED, "binary");
    return;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    ws.close(CLOSE_POLICY, "invalid");
    return;
  }
  const parsed = clientMessage.safeParse(json);
  if (!parsed.success) {
    ws.close(CLOSE_POLICY, "invalid");
    return;
  }
  const message = parsed.data;
  switch (message.t) {
    case "ping":
      ctx.hub.send(ws, { t: "pong" });
      return;
    case "unsub":
      ctx.hub.unsubscribe(ws, message.channel, "requested");
      return;
    case "sub": {
      const { channel } = message;
      try {
        await authorizeSubscription(ctx.db, {
          actor: { via: "session", userId: ws.data.userId, activeWorkspaceId: null },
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
      ctx.hub.send(ws, { t: "subscribed", channel });
      // Sin replay hasta F1-T20: quien reconecta con `since` recarga los datos del canal.
      if (message.since !== undefined) ctx.hub.send(ws, { t: "resync", channel });
      return;
    }
  }
}
