// Ajustes de un workspace por su dirección, una vez por petición: el layout y la página de cada
// sección los comparten.
import { notFound } from "next/navigation";
import { cache } from "react";
import { loadFromApi } from "./api";

/** Lo más largo que acepta la API como dirección; una más larga no puede existir. */
const SLUG_MAX = 64;

export const settingsFor = cache((slug: string) => {
  if (slug.length > SLUG_MAX) notFound();
  return loadFromApi((api) => api.workspaces.settings({ slug }));
});
