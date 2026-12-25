// Devolver el foco cuando el control que lo tenía se va de la página: al cancelar una confirmación, al
// hacerla (la fila se quita, o cambia de sitio, al releer los datos) o mientras se envía (un control
// desactivado lo pierde). Sin esto, quien usa teclado o lector vuelve al principio (WCAG 2.4.3).
import { useCallback, useEffect, useRef } from "react";

/** El foco no está en ningún control que se pueda usar. */
const lost = () => {
  const active = document.activeElement;
  return active === null || active === document.body || active.matches(":disabled");
};

/** `data`: lo que se vuelve a leer al terminar una acción; otra referencia es otra lectura. */
export function useFocusReturn(data: unknown) {
  const back = useRef<{ ids: readonly string[]; until: unknown } | null>(null);
  // En cada pintado: la fila puede irse, o volver a activarse su botón, varios después.
  useEffect(() => {
    const target = back.current;
    if (target === null) return;
    const last = target.until === null || target.until !== data;
    if (lost()) {
      // Uno plegado no cuenta. Si está a la vista pero aún desactivado, se espera: no se salta al
      // siguiente.
      const control = target.ids
        .map((id) => document.getElementById(id))
        .find((one) => one !== null && one.getClientRects().length > 0);
      control?.focus();
      if (last && control?.matches(":disabled") === true) return;
    }
    if (last) back.current = null;
  });
  /** Al control que abrió lo que se cierra. */
  const cancelled = useCallback((id: string) => {
    back.current = { ids: [id], until: null };
  }, []);
  /** Al primero de estos que siga ahí, hasta que se vuelvan a leer los datos. */
  const done = useCallback(
    (...ids: readonly string[]) => {
      back.current = { ids, until: data };
    },
    [data],
  );
  return { cancelled, done };
}
