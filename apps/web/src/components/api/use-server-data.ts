// Una carga del servidor manda sobre la caché del navegador al montar la pantalla (o al pasar a otra consulta): `initialData` solo
// vale para crearla, y la caché puede ser de una visita anterior o tener permisos viejos. Una carga
// posterior (la página se volvió a pedir) puede llegar después de datos más nuevos: solo avisa de que
// hay que releer.
import { hashKey, type QueryKey, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useRefreshTasks } from "../realtime/use-live";

export function useServerData(queryKey: QueryKey, loaded: unknown): void {
  const queryClient = useQueryClient();
  const refresh = useRefreshTasks();
  // `queryKey` es un array nuevo en cada render: solo se actúa ante una carga que no se ha visto.
  const seen = useRef<{ key: string; loaded: unknown } | null>(null);
  useEffect(() => {
    if (seen.current?.loaded === loaded) return;
    const key = hashKey(queryKey);
    const same = seen.current?.key === key;
    seen.current = { key, loaded };
    if (!same) queryClient.setQueryData(queryKey, loaded);
    else refresh();
  }, [loaded, queryClient, queryKey, refresh]);
}
