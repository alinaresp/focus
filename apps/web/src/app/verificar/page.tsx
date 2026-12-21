import { invitationReturnPath } from "@foco/core/account-forms";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { AccountShell } from "../../components/account/account-shell";
import { buttonClass } from "../../components/ui/button";
import { ConfirmEmail } from "./confirm-email";

// Destino del enlace de verificación (TRD D31): abrirlo no cambia nada; verifica el botón.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("verify");
  // Sin Referer: el token de la URL no sale hacia ningún otro sitio.
  return { title: t("title"), referrer: "no-referrer", robots: { index: false } };
}

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [t, params] = await Promise.all([getTranslations("verify"), searchParams]);
  const token = typeof params["token"] === "string" ? params["token"] : "";
  // Desde una invitación, se vuelve a ella; cualquier otro valor se ignora (FLUJO §1).
  const returnTo = invitationReturnPath(params["volver"]) ?? "/";
  return (
    <AccountShell title={t("title")}>
      {token === "" ? (
        <>
          <p role="alert" className="text-destructive-text">
            {t("invalid")}
          </p>
          {/* Al entrar sin verificar, Better Auth envía un enlace nuevo. */}
          <Link href="/entrar" className={buttonClass("secondary")}>
            {t("signIn")}
          </Link>
        </>
      ) : (
        <>
          <p className="text-muted-foreground">{t("intro")}</p>
          <ConfirmEmail token={token} returnTo={returnTo} />
        </>
      )}
    </AccountShell>
  );
}
