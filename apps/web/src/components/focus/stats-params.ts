// Filtros de `/foco/estadisticas` en la URL (FLUJO, mapa de rutas). La URL es de cualquiera: lo que no
// tiene la forma se ignora y lo demás lo valida la API.
import { parseAsString } from "nuqs/server";

export const statsParams = {
  desde: parseAsString,
  hasta: parseAsString,
  workspace: parseAsString,
  tarea: parseAsString,
};

export type StatsParams = Record<keyof typeof statsParams, string | null>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const short = (value: string | null) =>
  value === null || value.trim() === "" || value.length > 64 ? undefined : value.trim();

/** La entrada de `focus.stats` y `focus.export`. */
export function statsInput(params: StatsParams) {
  const from = params.desde !== null && DAY.test(params.desde) ? params.desde : undefined;
  const to = params.hasta !== null && DAY.test(params.hasta) ? params.hasta : undefined;
  const workspaceId = short(params.workspace);
  const taskId = short(params.tarea);
  return {
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
    ...(workspaceId === undefined ? {} : { workspaceId }),
    ...(taskId === undefined ? {} : { taskId }),
  };
}
