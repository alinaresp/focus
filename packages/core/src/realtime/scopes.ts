// Lo que un token deja ver de un evento que su cuenta sí puede recibir (TRD §8), en vivo y al
// reconectar: los de foco exigen `pomodoro` o `read`; todos los demás, `read`.
import type { Scope } from "../tokens/values";
import { parseChannel, type RealtimeEvent } from "./protocol";

/** El evento de foco solo con su temporizador, sin nada de la tarea ni de dónde está. */
export function withoutFocusTask(event: RealtimeEvent): RealtimeEvent {
  if (event["taskId"] === null) return event;
  const payload = { ...(event["payload"] as object), task: { visible: false } };
  return { ...event, workspaceId: null, projectId: null, boardId: null, taskId: null, payload };
}

/** El evento tal como le toca a ese socket; `null` si no le toca. `scopes` es `null` en una sesión. */
export function eventForScopes(
  channel: string,
  event: RealtimeEvent,
  scopes: readonly Scope[] | null,
): RealtimeEvent | null {
  if (scopes === null || scopes.includes("read")) return event;
  const focus = parseChannel(channel)?.kind === "user" && event.type.startsWith("pomodoro.");
  return focus && scopes.includes("pomodoro") ? withoutFocusTask(event) : null;
}
