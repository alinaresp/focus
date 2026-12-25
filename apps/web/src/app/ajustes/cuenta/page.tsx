// Ajustes de la cuenta (FLUJO §1): los datos, la contraseña y las sesiones abiertas de quien mira.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AccountNav } from "../../../components/settings/account-nav";
import { AccountSettingsView } from "../../../components/settings/account-settings";
import { AccountFrame, accountHome } from "../../../components/shell/account-frame";
import { loadFromApi } from "../../../server/api";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("ownAccount");
  return { title: t("title") };
}

export default async function AccountPage() {
  const [{ slug, workspaceId }, account] = await Promise.all([
    accountHome(),
    loadFromApi((api) => api.session.settings()),
  ]);
  const t = await getTranslations("ownAccount");
  // La suya puede no estar en la lista de este motor (`UTC`, un nombre antiguo): se ofrece igual.
  const timeZones = [
    ...new Set([account.timeZone, "UTC", ...Intl.supportedValuesOf("timeZone")]),
  ].sort();
  return (
    <AccountFrame slug={slug}>
      <AccountNav />
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <AccountSettingsView account={account} timeZones={timeZones} workspaceId={workspaceId} />
    </AccountFrame>
  );
}
