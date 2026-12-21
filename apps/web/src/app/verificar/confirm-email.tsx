"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ResendVerification } from "../../components/account/resend-verification";
import { Button } from "../../components/ui/button";

type State = "idle" | "pending" | "invalid" | "failed" | "alreadyVerified";

/** Email al que va dirigido el enlace, leído (sin verificar la firma) del token: solo sirve para
 * saber si la sesión que queda es la de esa cuenta. */
function emailOf(token: string): string | null {
  try {
    const payload = token.split(".")[1] ?? "";
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const email = (JSON.parse(json) as { email?: unknown }).email;
    return typeof email === "string" ? email.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** `returnTo`: la invitación desde la que se registró (ya validada) o `/`, donde el inicio decide:
 * crear workspace, Mis tareas, la invitación pendiente o lo compartido (FLUJO §1). */
export function ConfirmEmail({ token, returnTo }: { token: string; returnTo: string }) {
  const t = useTranslations("verify");
  const [state, setState] = useState<State>("idle");
  const email = emailOf(token);

  async function confirm() {
    setState("pending");
    try {
      // Desde la página (Sec-Fetch-Site: same-origin) y con las cookies del navegador: Better Auth
      // verifica y abre la sesión.
      const response = await fetch(`/api/auth/verify-email?token=${encodeURIComponent(token)}`, {
        credentials: "same-origin",
      });
      if (response.ok) {
        // Un enlace ya usado también responde 200, sin abrir sesión: solo se entra si la sesión que
        // queda es la de la cuenta del enlace (no otra que ya estuviera abierta en el navegador).
        const session = await fetch("/api/auth/get-session", { credentials: "same-origin" });
        if (!session.ok) {
          setState("failed");
          return;
        }
        const body = (await session.json()) as { user?: { email?: unknown } } | null;
        const sessionEmail = body?.user?.email;
        if (typeof sessionEmail === "string" && sessionEmail.toLowerCase() === emailOf(token)) {
          window.location.assign(returnTo);
          return;
        }
        setState("alreadyVerified");
        return;
      }
      // Solo un token rechazado es «enlace no válido»; un 429 o un fallo del servidor se reintenta.
      setState(
        response.status >= 400 && response.status < 500 && response.status !== 429
          ? "invalid"
          : "failed",
      );
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Button onClick={confirm} disabled={state === "pending"}>
        {state === "pending" ? t("confirming") : t("confirm")}
      </Button>
      <output className="text-destructive-text min-h-6">
        {state === "idle" || state === "pending" ? null : t(state)}
      </output>
      {/* Caducado o ya usado sin confirmar: se puede pedir otro (FLUJO §1). */}
      {state === "invalid" && email !== null ? (
        <ResendVerification
          email={email}
          {...(returnTo === "/" ? {} : { callbackURL: returnTo })}
        />
      ) : null}
    </div>
  );
}
