// Los cambios de workspace activo de esta pestaña, de uno en uno y en el orden en que se abrieron: el
// último siempre gana, aunque el anterior tarde más en contestar (fila 80 de F0).
let last: Promise<void> | null = null;

interface Activation {
  workspaceId: string;
  /** Solo si el activo sigue siendo este; sin decirlo, sea cual sea. */
  expected?: string | null | undefined;
  send: (input: { workspaceId: string; expected?: string | null }) => Promise<unknown>;
}
/** El último que se pidió desde esta pestaña, haya salido ya o no. */
let newest: Activation | null = null;
/** Las que se han guardado: su condición, si la traían, ya se cumplió. */
const saved = new WeakSet<Activation>();
/** De las que se repitieron, cuál se guardó y pudo pisarlas. */
const overwriters = new WeakMap<Activation, string>();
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

function run(activation: Activation, patience: number, over?: string): Promise<void> {
  const mine: Promise<void> = waitForActivation(patience)
    .then(() => {
      const turn = ++sent;
      const settled = () => {
        // Tardó tanto que otra salió sin esperarla y pudo guardarse antes: se repite la última, pero solo
        // sobre lo que esta dejó, porque el activo pudo elegirlo después otra pestaña.
        if (turn !== sent && newest !== null && newest !== activation) {
          if (saved.has(activation)) overwriters.set(newest, activation.workspaceId);
          void run(newest, patience, activation.workspaceId);
        }
      };
      const { workspaceId } = activation;
      // La que traía una condición y aún no se ha guardado la conserva: solo valía si nadie había
      // elegido otro.
      const free = activation.expected === undefined || saved.has(activation);
      const expected = over !== undefined && free ? over : activation.expected;
      return activation
        .send({ workspaceId, ...(expected === undefined ? {} : { expected }) })
        .then(() => {
          saved.add(activation);
          settled();
          // Se guardó, pero lo dice cuando ya se había repetido sin saberlo: ahora sí, sobre lo que la pisó.
          const by = overwriters.get(activation);
          if (over === undefined && by !== undefined && newest === activation) {
            void run(activation, patience, by);
          }
        }, settled);
    })
    .finally(() => {
      if (last === mine) last = null;
    });
  last = mine;
  return mine;
}
