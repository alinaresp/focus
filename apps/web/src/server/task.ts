// La tarea de `/t/<clave>` para su página, sus metadatos y el panel del tablero. `cache`: en una
// misma petición se lee una sola vez.
import { notFound } from "next/navigation";
import { cache } from "react";
import { loadFromApi } from "./api";

/** Lo más largo que admite la API: una clave más larga no existe (la 404 normal). */
const REF_MAX = 64;

export const loadTask = cache((taskId: string) => {
  if (taskId.length > REF_MAX) notFound();
  return loadFromApi((api) => api.tasks.get({ taskId }));
});
