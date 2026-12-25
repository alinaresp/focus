// Los cambios de workspace activo de esta pestaña, de uno en uno y en el orden en que se abrieron: el
// último siempre gana, aunque el anterior tarde más en contestar (fila 80 de F0).
let last: Promise<void> | null = null;

interface Activation {
  workspaceId: string;
  send: () => Promise<unknown>;
}
/** El último que se pidió desde esta pestaña, haya salido ya o no. */
let newest: Activation | null = null;
let sent = 0;

/** Una petición colgada no detiene a la siguiente para siempre. */
const PATIENCE_MS = 5000;

/** Espera a los cambios en curso, si los hay; nunca falla. */
export async function waitForActivation(patience = PATIENCE_MS): Promise<void> {
  if (last === null) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const enough = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, patience);
  });
  await Promise.race([last, enough]);
  clearTimeout(timer);
}

/**
 * Si abrir ese workspace tiene que cambiar el activo: porque la página vio otro, o porque lo último que
 * pidió esta pestaña fue otro y la página se cargó antes de que se guardara.
 */
export function needsActivation(workspaceId: string, active: boolean): boolean {
  return !active || (newest !== null && newest.workspaceId !== workspaceId);
}

/** Sin efecto visible si falla: la próxima visita lo reintenta. */
export function enqueueActivation(activation: Activation, patience = PATIENCE_MS): Promise<void> {
  newest = activation;
  return run(activation, patience);
}

function run(activation: Activation, patience: number): Promise<void> {
  const mine: Promise<void> = waitForActivation(patience)
    .then(() => {
      const turn = ++sent;
      const settled = () => {
        // Tardó tanto que otra salió sin esperarla y pudo guardarse antes: se repite la última.
        if (turn !== sent && newest !== null && newest !== activation) void run(newest, patience);
      };
      return activation.send().then(settled, settled);
    })
    .finally(() => {
      if (last === mine) last = null;
    });
  last = mine;
  return mine;
}
