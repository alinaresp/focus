"use client";

// Lo que cada pantalla vuelve a leer cuando cambia algo de sus canales (TRD §8). El evento es solo la
// señal: los datos, con los permisos de hoy, los da siempre la API o el servidor.
import type { WorkspaceStructure } from "@foco/core";
import { type ChannelName, userChannel } from "@foco/core/realtime-protocol";
import { CancelledError, type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useMemo } from "react";
import { apiError } from "../api/errors";
import { useTRPC } from "../api/trpc";
import type { WorkspaceOption } from "../shell/workspace-switcher";
import { workspaceChannels } from "./channels";
import { useChannels } from "./realtime-provider";
import { createRefresher } from "./refresh";

/** Uno por caché: el tablero y el panel de una tarea reciben el mismo evento y leen una vez. */
const refreshers = new WeakMap<QueryClient, () => void>();

/** Vuelve a leer lo de `tasks` que esté a la vista. */
export function useRefreshTasks(): () => void {
  const queryClient = useQueryClient();
  const trpc = useTRPC();
  return useMemo(() => {
    const known = refreshers.get(queryClient);
    if (known !== undefined) return known;
    const all = trpc.tasks.pathFilter();
    const read = () => queryClient.invalidateQueries(all, { throwOnError: true });
    const refresh = createRefresher(async () => {
      // Una primera lectura en curso no se reinicia al invalidar, y pudo empezar antes del cambio:
      // cuando termine se lee otra vez.
      const early = queryClient
        .getQueryCache()
        .findAll({ ...all, fetchStatus: "fetching" })
        .some((query) => query.state.data === undefined);
      try {
        await read();
        if (early) await read();
      } catch (error) {
        // Una respuesta de la API (ya no existe, por ejemplo) no mejora al repetirla, y una lectura
        // cancelada la sustituye la de quien la canceló. Lo demás es la red o el servidor.
        if (error instanceof CancelledError) return;
        const { code } = apiError(error);
        if (code === undefined || code === "INTERNAL_SERVER_ERROR") throw error;
      }
    });
    refreshers.set(queryClient, refresh);
    return refresh;
  }, [queryClient, trpc]);
}

/** Vuelve a pedir la página al servidor: la barra lateral, los nombres y el acceso. */
function useRefreshPage(): () => void {
  const router = useRouter();
  return useMemo(() => createRefresher(async () => router.refresh()), [router]);
}

/** Tareas en vivo: un tablero, una lista, Mis tareas o una tarea abierta. */
export function useLiveTasks(channels: readonly ChannelName[]): void {
  const refresh = useRefreshTasks();
  const refreshPage = useRefreshPage();
  useChannels(channels, {
    event: refresh,
    resync: refresh,
    // Lo que se veía ya no existe para quien mira: la página y la tarea abierta lo dirán.
    lost: () => {
      refreshPage();
      refresh();
    },
  });
}

const STRUCTURE = /^(workspace|project|folder|board|member|grant)\./;

/** Lo que se ve del marco. El workspace activo de la sesión no se ve y cambia al abrir otro. */
const summary = (structure: WorkspaceStructure, workspaces: readonly WorkspaceOption[]) =>
  JSON.stringify([{ ...structure, seenActive: null }, workspaces]);

/** El marco de la app: nombres, proyectos y tableros, el rol propio y los workspaces que hay. */
export function useLiveShell(
  structure: WorkspaceStructure,
  workspaces: readonly WorkspaceOption[],
): void {
  const refresh = useRefreshPage();
  const refreshTasks = useRefreshTasks();
  const queryClient = useQueryClient();
  const trpc = useTRPC();
  const { slug } = structure;
  const { project } = useParams<{ project?: string }>();
  const shown = summary(structure, workspaces);
  /** Lo que se ve es de cuando se pidió la página: algo pudo cambiar antes de empezar a escuchar. Se
   * miran solo la estructura y los workspaces, y la página entera se pide si son otros. */
  const check = async () => {
    try {
      const now = await Promise.all([
        queryClient.fetchQuery({
          ...trpc.workspaces.structure.queryOptions({ slug }),
          staleTime: 0,
        }),
        queryClient.fetchQuery({ ...trpc.workspaces.list.queryOptions(), staleTime: 0 }),
      ]);
      if (summary(...now) !== shown) refresh();
    } catch {
      refresh();
    }
  };
  useChannels([userChannel(structure.userId), ...workspaceChannels(structure, project)], {
    event: (event) => {
      if (STRUCTURE.test(event.type)) refresh();
      // Los tags son del workspace: no pasan por el canal de ningún tablero.
      if (event.type.startsWith("tag.")) refreshTasks();
    },
    resync: (first) => {
      if (first) void check();
      else refresh();
    },
    lost: refresh,
  });
}
