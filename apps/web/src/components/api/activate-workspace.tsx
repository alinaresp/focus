"use client";

// Fija el workspace activo de la sesión cuando la página muestra otro (D38: `session.setActive`,
// una sola sentencia en `core`). Con `active` (la página ya lo vio activo), solo si esta pestaña pidió
// otro después. Con `expected` (el inicio tras entrar), solo si el activo sigue siendo el que vio la
// página: si otra pestaña lo cambió, no se pisa. Sin `expected` (abrir un workspace), el cambio es lo
// que se pidió. Sin efecto visible, y sigue aunque la página se desmonte.
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { enqueueActivation, needsActivation } from "./activation-queue";
import { useTRPC } from "./trpc";

export function ActivateWorkspace({
  workspaceId,
  active = false,
  expected,
}: {
  workspaceId: string;
  active?: boolean;
  expected?: string | null;
}) {
  const trpc = useTRPC();
  const { mutateAsync } = useMutation(trpc.session.setActive.mutationOptions());
  useEffect(() => {
    if (!needsActivation(workspaceId, active)) return;
    void enqueueActivation({
      workspaceId,
      send: () => mutateAsync({ workspaceId, ...(expected === undefined ? {} : { expected }) }),
    });
  }, [workspaceId, active, expected, mutateAsync]);
  return null;
}
