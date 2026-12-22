// Suscribirse a un canal (TRD §8): `ws:<id>` exige `workspace.subscribe` (roles, nunca un guest) y
// `user:<id>`, ser esa cuenta. Cualquier otro caso es `NotFound`: un canal ajeno no existe para quien
// lo pide (ws.user-channel-not-spoofable, ws.guest-cannot-sub-workspace-channel).
import { type Actor, authorize } from "../../auth/can";
import { resolveWorkspace } from "../../auth/resolve";
import { NotFound } from "../../errors";
import { parseChannel } from "../../realtime/protocol";
import { readUseCase } from "../define";

export const authorizeSubscription = readUseCase(
  "realtime.authorizeSubscription",
  async (tx, input: { actor: Actor; channel: string }): Promise<void> => {
    const channel = parseChannel(input.channel);
    if (channel === null) throw new NotFound("channel");
    if (channel.kind === "user") {
      if (input.actor.via !== "session" || input.actor.userId !== channel.userId) {
        throw new NotFound("channel");
      }
      return;
    }
    try {
      const workspace = await resolveWorkspace(tx, channel.workspaceId);
      await authorize(tx, input.actor, "workspace.subscribe", workspace);
    } catch (error) {
      if (error instanceof NotFound) throw new NotFound("channel");
      throw error;
    }
  },
);
