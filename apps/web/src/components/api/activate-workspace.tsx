"use client";

// Fija el workspace activo de la sesión cuando la página muestra otro (D38: `session.setActive`,
// una sola sentencia en `core`). Con `expected` (el inicio tras entrar), solo si el activo sigue
// siendo el que vio la página: si otra pestaña lo cambió, no se pisa. Sin `expected` (abrir los
// ajustes de un workspace), el cambio es lo que se pidió. Sin efecto visible: si falla, la próxima
// visita lo reintenta. La activación sigue aunque la página se desmonte, y `waitForActivation`
// deja esperarla antes de salir hacia otra página que dependa del activo.
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTRPC } from "./trpc";

let pending: Promise<void> | null = null;

/** Espera a la activación en curso, si la hay (nunca falla). */
export function waitForActivation(): Promise<void> {
  return pending ?? Promise.resolve();
}

export function ActivateWorkspace({
  workspaceId,
  expected,
}: {
  workspaceId: string;
  expected?: string | null;
}) {
  const trpc = useTRPC();
  const { mutateAsync } = useMutation(trpc.session.setActive.mutationOptions());
  useEffect(() => {
    const run = mutateAsync({
      workspaceId,
      ...(expected === undefined ? {} : { expected }),
    }).then(
      () => undefined,
      // Un Conflict (otra pestaña lo cambió) o un fallo: se deja como está.
      () => undefined,
    );
    const mine = run.finally(() => {
      if (pending === mine) pending = null;
    });
    pending = mine;
  }, [workspaceId, expected, mutateAsync]);
  return null;
}
