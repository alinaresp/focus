"use client";

// Indicador discreto de conexión (DESIGN-SYSTEM §9): «Reconectando…» mientras no llega nada en vivo;
// al volver desaparece, sin toast. Con la sesión cerrada no hay a qué reconectar: ofrece volver a
// entrar sin salir de la página.
import { WifiOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { askSignIn } from "../account/ask-sign-in";
import { useConnection } from "./realtime-provider";

export function ConnectionChip({ className = "" }: { className?: string }) {
  const t = useTranslations("connection");
  const connection = useConnection();
  return (
    <output className={className}>
      {connection === "online" ? null : (
        <span className="bg-warning-soft text-on-warning-soft rounded-control inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold">
          <WifiOff aria-hidden="true" className="size-4" />
          {connection === "reconnecting" ? (
            t("reconnecting")
          ) : (
            <>
              {t("signedOut")}
              <button
                type="button"
                onClick={askSignIn}
                className="inline-flex min-h-11 items-center px-1 underline"
              >
                {t("signIn")}
              </button>
            </>
          )}
        </span>
      )}
    </output>
  );
}
