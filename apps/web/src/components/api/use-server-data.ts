// Una carga nueva del servidor manda sobre la caché del navegador: `initialData` solo vale para
// crearla, y la caché puede ser de una visita anterior o tener permisos viejos. También al montar.
import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

export function useServerData(queryKey: QueryKey, loaded: unknown): void {
  const queryClient = useQueryClient();
  // `queryKey` es un array nuevo en cada render: solo se actúa ante una carga que no se ha visto.
  const seen = useRef<unknown>(null);
  useEffect(() => {
    if (seen.current === loaded) return;
    seen.current = loaded;
    queryClient.setQueryData(queryKey, loaded);
  }, [loaded, queryClient, queryKey]);
}
