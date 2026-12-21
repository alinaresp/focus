"use client";

// Aceptar (FLUJO §4): la membresía (y el grant, si lo lleva) los crea `core` en una transacción.
// Sin grant, el workspace pasa a ser el activo y se va a su Mis tareas; con grant, a lo compartido.
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormMessage } from "../../../components/account/account-shell";
import { authPost } from "../../../components/account/auth-api";
import { useHydrated } from "../../../components/account/use-hydrated";
import { apiError } from "../../../components/api/errors";
import { useTRPC } from "../../../components/api/trpc";
import { Button } from "../../../components/ui/button";

export function AcceptInvitation({ invitationId }: { invitationId: string }) {
  const t = useTranslations("invitation");
  const trpc = useTRPC();
  const router = useRouter();
  const hydrated = useHydrated();
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // Aceptada pero sin poder activarla: se reintenta solo la activación, no la aceptación.
  const [unopened, setUnopened] = useState<string | null>(null);
  const accept = useMutation(trpc.invitations.accept.mutationOptions());

  async function open(workspaceId: string) {
    setLeaving(true);
    const activated = await authPost("/organization/set-active", { organizationId: workspaceId });
    if (activated.status === 200) {
      window.location.assign("/me");
      return;
    }
    setLeaving(false);
    setUnopened(workspaceId);
  }

  if (unopened !== null) {
    return (
      <div className="flex flex-col gap-3">
        <FormMessage kind="error">{t("openFailed")}</FormMessage>
        <Button onClick={() => void open(unopened)} disabled={leaving}>
          {t("open")}
        </Button>
      </div>
    );
  }

  async function onAccept() {
    setFailed(false);
    try {
      const result = await accept.mutateAsync({ invitationId });
      if (result.grant !== null) {
        setLeaving(true);
        window.location.assign("/compartido");
        return;
      }
      await open(result.workspaceId);
    } catch (error) {
      const { code, reason } = apiError(error);
      // Ya no vale, o ya la aceptó (otra pestaña): la página lo dice al volver a cargarse.
      if (code === "NOT_FOUND" || reason === "invitation_already_accepted") router.refresh();
      else setFailed(true);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Button onClick={onAccept} disabled={accept.isPending || leaving || !hydrated}>
        {accept.isPending || leaving ? t("accepting") : t("accept")}
      </Button>
      {failed ? <FormMessage kind="error">{t("failed")}</FormMessage> : null}
    </div>
  );
}
