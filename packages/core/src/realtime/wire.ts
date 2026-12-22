// Forma de un evento en el socket (TRD §8).
import type { StoredEvent } from "../events/outbox";
import type { RealtimeEvent } from "./protocol";

/** El evento tal como sale por el socket: sin el token ni nada interno. */
export function wireEvent(event: StoredEvent): RealtimeEvent {
  return {
    id: event.id,
    seq: event.seq,
    createdAt: event.createdAt,
    type: event.type,
    workspaceId: event.workspaceId,
    projectId: event.projectId,
    boardId: event.boardId,
    taskId: event.taskId,
    actorId: event.actorId,
    actorClient: event.actorClient,
    clientLabel: event.clientLabel,
    payload: event.payload,
  };
}
