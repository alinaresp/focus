"use client";

// Cerrar sesión desde una invitación de otra cuenta (FLUJO §4): al volver a cargar, la página ya
// ofrece crear la cuenta del email invitado o entrar con ella.
import { useTranslations } from "next-intl";
import { useState } from "react";
import { FormMessage } from "../../../components/account/account-shell";
import { authPost } from "../../../components/account/auth-api";
import { useHydrated } from "../../../components/account/use-hydrated";
import { Button } from "../../../components/ui/button";

export function SignOutButton() {
  const t = useTranslations("invitation");
  const hydrated = useHydrated();
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");

  async function signOut() {
    setState("pending");
    const result = await authPost("/sign-out", {});
    if (result.status === 200) {
      window.location.reload();
      return;
    }
    setState("failed");
  }

  return (
    <div className="flex flex-col gap-3">
      <Button variant="secondary" onClick={signOut} disabled={state === "pending" || !hydrated}>
        {state === "pending" ? t("signingOut") : t("signOut")}
      </Button>
      {state === "failed" ? <FormMessage kind="error">{t("signOutFailed")}</FormMessage> : null}
    </div>
  );
}
