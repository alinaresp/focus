"use client";

// Controles que no se pueden tocar hasta que React hidrata. Antes, el navegador marcaría la casilla o
// cambiaría la lista sin que React se enterase: la pantalla enseñaría algo que ni se guarda ni se envía
// (un token con otros permisos que los marcados, por ejemplo).
import type { ReactNode } from "react";
import { useHydrated } from "../account/use-hydrated";

export function HydratedFields({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  return (
    <fieldset disabled={!hydrated} className="contents">
      {children}
    </fieldset>
  );
}
