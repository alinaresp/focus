"use client";

// Lo que cada pantalla vuelve a leer cuando cambia algo de sus canales (TRD §8). El evento es solo la
// señal: los datos, con los permisos de hoy, los da siempre la API o el servidor.
import type { WorkspaceStructure } from "@foco/core";
import { type ChannelName, userChannel } from "@foco/core/realtime-protocol";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef } from "react";
import { useTRPC } from "../api/trpc";
import type { WorkspaceOption } from "../shell/workspace-switcher";
import { workspaceChannels } from "./channels";
import { useChannels } from "./realtime-provider";
import { createRefresher, refreshIfChanged } from "./refresh";
import { refreshQueries } from "./refresh-queries";

/** Uno por caché: el tablero y el panel de una tarea reciben el mismo evento y leen una vez. */
const refreshers = new WeakMap<QueryClient, () => void>();

/** Vuelve a leer lo de `tasks` que esté a la vista. */
export function useRefreshTasks(): () => void {
  const queryClient = useQueryClient();
  const trpc = useTRPC();
  return useMemo(() => {
    const known = refreshers.get(queryClient);
    if (known !== undefined) return known;
    const refresh = refreshQueries(queryClient, trpc.tasks.pathFilter());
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
    // De los de foco, solo el que cambia el tiempo dedicado: pausar no toca ninguna tarea.
    event: ({ type }) => {
      if (!type.startsWith("pomodoro.") || type === "pomodoro.completed") refresh();
    },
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
  const checking = useRef<AbortController | null>(null);
  // Al pasar a otro workspace o salir, lo pendiente era sobre el anterior.
  useEffect(() => () => checking.current?.abort(), [slug]);
  const changed = async () => {
    const now = await Promise.all([
      queryClient.fetchQuery({
        ...trpc.workspaces.structure.queryOptions({ slug }),
        staleTime: 0,
      }),
      queryClient.fetchQuery({ ...trpc.workspaces.list.queryOptions(), staleTime: 0 }),
    ]);
    return summary(...now) !== shown;
  };
  useChannels([userChannel(structure.userId), ...workspaceChannels(structure, project)], {
    event: (event) => {
      if (STRUCTURE.test(event.type)) refresh();
      // Los tags son del workspace: no pasan por el canal de ningún tablero.
      if (event.type.startsWith("tag.")) refreshTasks();
    },
    resync: (first) => {
      if (first) {
        checking.current?.abort();
        checking.current = new AbortController();
        void refreshIfChanged(changed, refresh, checking.current.signal);
      } else refresh();
    },
    lost: refresh,
  });
}
