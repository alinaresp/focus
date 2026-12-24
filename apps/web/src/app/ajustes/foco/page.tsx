// Ajustes de foco de la cuenta (FLUJO §12).
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FocusSettingsForm } from "../../../components/focus/focus-settings";
import { AccountNav } from "../../../components/settings/account-nav";
import { AccountFrame, accountHome } from "../../../components/shell/account-frame";
import { loadFromApi } from "../../../server/api";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("focusSettings");
  return { title: t("title") };
}

export default async function FocusSettingsPage() {
  const [{ slug }, settings] = await Promise.all([
    accountHome(),
    loadFromApi((api) => api.focus.settings()),
  ]);
  const t = await getTranslations("focusSettings");
  return (
    <AccountFrame slug={slug}>
      <AccountNav />
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <FocusSettingsForm initial={settings} />
    </AccountFrame>
  );
}
