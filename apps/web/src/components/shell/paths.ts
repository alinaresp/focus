// Rutas de proyecto y tablero (FLUJO, mapa de rutas), para páginas del servidor y componentes.
export function projectPath(workspaceSlug: string, projectSlug: string): string {
  return `/w/${encodeURIComponent(workspaceSlug)}/p/${encodeURIComponent(projectSlug)}`;
}

export function boardPath(workspaceSlug: string, projectSlug: string, boardSlug: string): string {
  return `${projectPath(workspaceSlug, projectSlug)}/b/${encodeURIComponent(boardSlug)}`;
}

/** Mis tareas de un workspace. Lleva cuál es: la página lo enseña y lo activa aunque el activo sea aún
 * otro, también en otra pestaña o antes de hidratar (fila 78). */
export function homePath(workspaceSlug: string): string {
  return `/me?${new URLSearchParams({ w: workspaceSlug })}`;
}

/** La vista de papelera del workspace. */
export function trashPath(workspaceSlug: string): string {
  return `/w/${encodeURIComponent(workspaceSlug)}/papelera`;
}

/** Enlace canónico de una tarea, por su clave (`FOC-42`). */
export function taskPath(key: string): string {
  return `/t/${encodeURIComponent(key)}`;
}
