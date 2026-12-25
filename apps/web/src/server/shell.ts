// Datos del marco de la app (barra lateral): la estructura del workspace, los workspaces de la
// persona y su cuenta. `cache`: el layout y la página de una misma petición lo piden una sola vez.
import { notFound } from "next/navigation";
import { cache } from "react";
import { loadFromApi } from "./api";
import { server } from "./services";

/** Lo más largo que admite la API: una dirección más larga no existe (la 404 normal). */
export const SLUG_MAX = 64;

export const loadShell = cache((slug: string) => {
  if (slug.length > SLUG_MAX) notFound();
  return loadFromApi(async (api) => {
    const [structure, workspaces, account] = await Promise.all([
      api.workspaces.structure({ slug }),
      api.workspaces.list(),
      api.session.account(),
    ]);
    return { structure, workspaces, account, wsUrl: server().env.WS_PUBLIC_URL };
  });
});

export type Shell = Awaited<ReturnType<typeof loadShell>>;
