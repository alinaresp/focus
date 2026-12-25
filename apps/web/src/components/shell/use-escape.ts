// Escape cierra lo que esté abierto (un panel, un desplegable) mientras lo esté: solo lo último que se
// abrió, y nada si un formulario de dentro ya se quedó con la tecla (`preventDefault`).
import { useEffect, useRef } from "react";

const open: (() => void)[] = [];

function listener(event: KeyboardEvent): void {
  if (event.key === "Escape" && !event.defaultPrevented) open.at(-1)?.();
}

/** `what`: lo que está abierto, o `null`. Si pasa a ser otro, cuenta como recién abierto. */
export function useEscape(what: string | null, onEscape: () => void): void {
  const latest = useRef(onEscape);
  useEffect(() => {
    latest.current = onEscape;
  });
  useEffect(() => {
    if (what === null) return;
    const close = () => latest.current();
    if (open.length === 0) document.addEventListener("keydown", listener);
    open.push(close);
    return () => {
      open.splice(open.indexOf(close), 1);
      if (open.length === 0) document.removeEventListener("keydown", listener);
    };
  }, [what]);
}
