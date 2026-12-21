// La API desde una página del servidor (TRD D7: también aquí todo pasa por el router). Aplica la
// regla de acceso de FLUJO: sin sesión, a /entrar?volver=<ruta>; sin acceso, la 404 normal.
import { isPublicError } from "@foco/api";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { LOGIN_PATH, RETURN_PARAM } from "../proxy";
import { server } from "./services";

type Api = ReturnType<ReturnType<typeof server>["callApi"]>;

/** Ejecuta `read` con la sesión de la petición; `path` es la ruta a la que volver tras entrar. */
export async function loadFromApi<T>(path: string, read: (api: Api) => Promise<T>): Promise<T> {
  // Primero las cabeceras: hacen la página dinámica antes de crear los servicios, que en
  // `next build` no tienen variables de entorno.
  const requestHeaders = await headers();
  const api = server().callApi(requestHeaders);
  let outcome: "login" | "missing";
  try {
    return await read(api);
  } catch (error) {
    if (!isPublicError(error)) throw error;
    if (error.code === "UNAUTHORIZED") outcome = "login";
    else if (error.code === "NOT_FOUND" || error.code === "FORBIDDEN") outcome = "missing";
    else throw error;
  }
  // Fuera del try: `redirect` y `notFound` se señalan lanzando.
  if (outcome === "missing") notFound();
  redirect(`${LOGIN_PATH}?${new URLSearchParams({ [RETURN_PARAM]: path })}`);
}
