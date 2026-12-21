"use client";

// «Abrir el workspace» de una invitación ya aceptada (fila 76): lo hace el activo y va a su Mis
// tareas, sin volver a aceptar (si la respuesta de aceptar se perdió o se recargó la página).
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { FormMessage } from "../../../components/account/account-shell";
import { useHydrated } from "../../../components/account/use-hydrated";
import { useTRPC } from "../../../components/api/trpc";
import { Button } from "../../../components/ui/button";

export function OpenWorkspace({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations("invitation");
  const trpc = useTRPC();
  const hydrated = useHydrated();
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");
  const setActive = useMutation(trpc.session.setActive.mutationOptions());

  async function open() {
    setState("pending");
    try {
      await setActive.mutateAsync({ workspaceId });
      window.location.assign("/me");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Button onClick={open} disabled={state === "pending" || !hydrated}>
        {t("open")}
      </Button>
      {state === "failed" ? <FormMessage kind="error">{t("openFailedAgain")}</FormMessage> : null}
    </div>
  );
}
