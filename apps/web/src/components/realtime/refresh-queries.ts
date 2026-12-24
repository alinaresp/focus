// Volver a leer un grupo de consultas tras un aviso del tiempo real.
import { CancelledError, type QueryClient, type QueryFilters } from "@tanstack/react-query";
import { apiError } from "../api/errors";
import { createRefresher } from "./refresh";

export function refreshQueries(queryClient: QueryClient, all: QueryFilters): () => void {
  const read = () => queryClient.invalidateQueries(all, { throwOnError: true });
  return createRefresher(async () => {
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
}
