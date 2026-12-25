// Los cambios de workspace activo de esta pestaña, de uno en uno y en el orden en que se abrieron: el
// último siempre gana, aunque el anterior tarde más en contestar (fila 80).
let last: Promise<void> | null = null;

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

/** Sin efecto visible si falla: la próxima visita lo reintenta. */
export function enqueueActivation(
  send: () => Promise<unknown>,
  patience = PATIENCE_MS,
): Promise<void> {
  const mine: Promise<void> = waitForActivation(patience)
    .then(send)
    .then(
      () => undefined,
      () => undefined,
    )
    .finally(() => {
      if (last === mine) last = null;
    });
  last = mine;
  return mine;
}
