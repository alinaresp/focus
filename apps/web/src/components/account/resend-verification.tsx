"use client";

// «Reenviar enlace» (FLUJO §1): la respuesta es la misma exista o no la cuenta; el límite es de
// uno por minuto (por IP en Better Auth y por cuenta en core).
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "../ui/button";
import { authPost } from "./auth-api";
import { FormMessage } from "./account-shell";

type State = "idle" | "sending" | "sent" | "wait" | "failed";

export function ResendVerification({
  email,
  callbackURL,
}: {
  email: string;
  /** Desde una invitación: el enlace nuevo también devuelve a ella. */
  callbackURL?: string;
}) {
  const t = useTranslations("account");
  const [state, setState] = useState<State>("idle");

  async function resend() {
    setState("sending");
    // Sin la sesión que haya en el navegador: con la de otra cuenta, Better Auth lo rechazaría.
    const result = await authPost(
      "/send-verification-email",
      { email, ...(callbackURL === undefined ? {} : { callbackURL }) },
      { anonymous: true },
    );
    setState(result.status === 200 ? "sent" : result.status === 429 ? "wait" : "failed");
  }

  return (
    <div className="flex flex-col gap-3">
      <Button variant="secondary" onClick={resend} disabled={state === "sending"}>
        {state === "sending" ? t("resend.sending") : t("resend.action")}
      </Button>
      {/* Región viva presente desde el principio: el resultado se anuncia al llegar. */}
      <div aria-live="polite">
        {state === "sent" ? <FormMessage kind="info">{t("resend.sent")}</FormMessage> : null}
        {state === "wait" ? <FormMessage kind="error">{t("resend.wait")}</FormMessage> : null}
        {state === "failed" ? <FormMessage kind="error">{t("errors.failed")}</FormMessage> : null}
      </div>
    </div>
  );
}
