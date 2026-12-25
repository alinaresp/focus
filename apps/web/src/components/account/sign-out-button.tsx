"use client";

// «Cerrar sesión» en las pantallas sin el marco de la app: una invitación de otra cuenta (FLUJO §4),
// que al recargar ofrece crear la del email invitado o entrar con ella, y crear el primer workspace.
import { useTranslations } from "next-intl";
import { Button } from "../ui/button";
import { FormMessage } from "./account-shell";
import { useHydrated } from "./use-hydrated";
import { toSignIn, useSignOut } from "./use-sign-out";

export function SignOutButton({ stay = false }: { stay?: boolean }) {
  const t = useTranslations("account.signOut");
  const hydrated = useHydrated();
  const { state, signOut } = useSignOut(stay ? () => window.location.reload() : toSignIn);
  return (
    <div className="flex flex-col gap-3">
      <Button
        variant={stay ? "secondary" : "ghost"}
        onClick={() => void signOut()}
        disabled={state === "pending" || !hydrated}
      >
        {t(state === "pending" ? "pending" : "action")}
      </Button>
      {state === "failed" ? <FormMessage kind="error">{t("failed")}</FormMessage> : null}
    </div>
  );
}
