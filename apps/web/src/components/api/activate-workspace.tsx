"use client";

// Fija el workspace activo de la sesión cuando la página muestra otro (inicio tras entrar, TRD §9:
// `organization/set-active`, que reescribe la cookie cacheada). Solo rellena un activo que falta o
// no vale: si el de la base ya no es el que vio la página (otra pestaña lo cambió, o la página leyó
// la cookie cacheada), no lo toca. Sin efecto visible: si falla, la próxima visita lo reintenta.
import { useEffect } from "react";
import { authGet, authPost } from "../account/auth-api";

export function ActivateWorkspace({
  workspaceId,
  seenActive,
}: {
  workspaceId: string;
  seenActive: string | null;
}) {
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const current = await authGet("/get-session?disableCookieCache=true", controller.signal);
      if (controller.signal.aborted || current.status !== 200) return;
      const session = (current.data as { session?: { activeOrganizationId?: string | null } })
        ?.session;
      if (session === undefined || (session.activeOrganizationId ?? null) !== seenActive) return;
      await authPost("/organization/set-active", { organizationId: workspaceId });
    })();
    return () => controller.abort();
  }, [workspaceId, seenActive]);
  return null;
}
