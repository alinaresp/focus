// Por qué canales pasa cada evento (TRD §8) y qué eventos pueden quitarle el acceso a alguien.
import type { EventType } from "../events/catalog";
import type { StoredEvent } from "../events/outbox";
import {
  boardChannel,
  type ChannelName,
  projectChannel,
  taskChannel,
  userChannel,
  wsChannel,
} from "./protocol";

/** Los de foco: siempre llevan la cuenta en `actorId`, aunque los emita el sistema (TRD §5). */
export const isFocusEvent = (event: Pick<StoredEvent, "type">): boolean =>
  event.type.startsWith("pomodoro.");

/** Un foco terminado cambia el tiempo dedicado de su tarea, y es lo único de él que ven los demás. */
export const changesTaskTime = (event: Pick<StoredEvent, "type" | "taskId">): boolean =>
  event.type === "pomodoro.completed" && event.taskId !== null;

/** Canales que contienen el evento: los de su workspace, proyecto, tablero y tarea; en una
 * transferencia, también los de origen; para `workspace.deleted`, el `user:` de cada cuenta que era
 * miembro (el evento ya no tiene workspace); y, para los de foco, solo el `user:` de su cuenta: nadie
 * más ve quién está en foco ni en qué (PRD DP-20). */
export function eventChannels(event: StoredEvent): ChannelName[] {
  if (event.type === "workspace.deleted") return event.payload.memberIds.map(userChannel);
  if (isFocusEvent(event)) return event.actorId === null ? [] : [userChannel(event.actorId)];
  const channels: ChannelName[] = [];
  if (event.workspaceId !== null) channels.push(wsChannel(event.workspaceId));
  if (event.projectId !== null) channels.push(projectChannel(event.projectId));
  if (event.boardId !== null) channels.push(boardChannel(event.boardId));
  if (event.taskId !== null) channels.push(taskChannel(event.taskId));
  if (event.type === "task.transferred") {
    channels.push(projectChannel(event.payload.fromProjectId));
    channels.push(boardChannel(event.payload.fromBoardId));
  }
  return [...new Set(channels)];
}

/** Cuentas cuyas suscripciones hay que recomprobar antes de entregar este evento o cualquier otro
 * posterior (TRD §8, «Pérdida de acceso»). */
export function accessLossAccounts(event: StoredEvent): readonly string[] | "everyone" {
  switch (event.type) {
    case "member.removed":
    case "member.role_changed":
    case "grant.revoked":
      return [event.payload.userId];
    case "workspace.deleted":
      return event.payload.memberIds;
    // Quien leía la tarea, o una de sus subtareas, por un grant del proyecto de origen: el evento no
    // dice quiénes son.
    case "task.transferred":
      return event.payload.fromProjectId === event.projectId ? [] : "everyone";
    default:
      return [];
  }
}

/** Eventos de una tarea que cambian también sus subtareas, que el evento no nombra. */
export const SUBTASK_EVENTS: ReadonlySet<string> = new Set<EventType>([
  "task.transferred",
  "task.trashed",
  "task.restored",
]);
export const changesSubtasks = (event: StoredEvent): boolean => SUBTASK_EVENTS.has(event.type);

/** Eventos de un proyecto que cambian lo que se puede hacer con sus tareas, que el evento no nombra. */
export const PROJECT_TASK_EVENTS: ReadonlySet<string> = new Set<EventType>([
  "project.archived",
  "project.unarchived",
]);
export const changesProjectTasks = (event: StoredEvent): boolean =>
  PROJECT_TASK_EVENTS.has(event.type);
