// Suscribirse a un canal (TRD §8): `ws:<id>` exige `workspace.subscribe` (roles, nunca un guest);
// `project:<id>` y `board:<id>`, `project.read`; `task:<id>`, `task.read`; y `user:<id>`, ser esa
// cuenta y, con token, el scope `read` o `pomodoro` (qué eventos le llegan, en `realtime/scopes.ts`). Cualquier otro caso es `NotFound`: un canal ajeno no existe para quien lo pide
// (ws.user-channel-not-spoofable, ws.guest-cannot-sub-workspace-channel).
import { type Actor, authorize } from "../../auth/can";
import { resolveWorkspace } from "../../auth/resolve";
import type { Tx } from "../../db/client";
import { NotFound } from "../../errors";
import { type Channel, parseChannel } from "../../realtime/protocol";
import { resolveBoard, resolveProject } from "../../work/resolve";
import { resolveTask } from "../../work/tasks";
import { readUseCase } from "../define";

async function authorizeChannel(tx: Tx, actor: Actor, { kind, id }: Channel): Promise<void> {
  switch (kind) {
    case "user": {
      const hears =
        actor.via === "session" ||
        (actor.via === "token" &&
          (actor.scopes.includes("read") || actor.scopes.includes("pomodoro")));
      if (!hears || actor.userId !== id) throw new NotFound("channel");
      return;
    }
    case "ws":
      return authorize(tx, actor, "workspace.subscribe", await resolveWorkspace(tx, id));
    case "project":
      return authorize(tx, actor, "project.read", await resolveProject(tx, id));
    case "board": {
      const board = await resolveBoard(tx, id);
      return authorize(tx, actor, "project.read", await resolveProject(tx, board.projectId));
    }
    case "task":
      return authorize(tx, actor, "task.read", await resolveTask(tx, id, undefined, actor));
  }
}

export const authorizeSubscription = readUseCase(
  "realtime.authorizeSubscription",
  async (tx, input: { actor: Actor; channel: string }): Promise<void> => {
    const channel = parseChannel(input.channel);
    if (channel === null) throw new NotFound("channel");
    try {
      await authorizeChannel(tx, input.actor, channel);
    } catch (error) {
      if (error instanceof NotFound) throw new NotFound("channel");
      throw error;
    }
  },
);
