import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AccountShell } from "../../components/account/account-shell";
import { NewPasswordForm } from "./new-password-form";
import { RequestResetForm } from "./request-reset-form";

// Sin token: pedir el enlace. Con `?token=` (el enlace del email): elegir la contraseña nueva.
// Sin Referer: el token de la URL no sale hacia ningún otro sitio.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("recover");
  return { title: t("title"), referrer: "no-referrer", robots: { index: false } };
}

export default async function RecoverPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [t, params] = await Promise.all([getTranslations("recover"), searchParams]);
  const token = typeof params["token"] === "string" ? params["token"] : "";
  return token === "" ? (
    <AccountShell title={t("title")}>
      <RequestResetForm />
    </AccountShell>
  ) : (
    <AccountShell title={t("newTitle")}>
      <NewPasswordForm token={token} />
    </AccountShell>
  );
}
