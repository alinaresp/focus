// Tokens personales de la cuenta (FLUJO §13).
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AccountNav } from "../../../components/settings/account-nav";
import { TokenSettings } from "../../../components/settings/token-settings";
import { AccountFrame, accountHome } from "../../../components/shell/account-frame";
import { loadFromApi } from "../../../server/api";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("tokens");
  return { title: t("title") };
}

export default async function TokensPage() {
  const [{ slug }, list] = await Promise.all([
    accountHome(),
    loadFromApi((api) => api.tokens.list()),
  ]);
  const t = await getTranslations("tokens");
  return (
    <AccountFrame slug={slug}>
      <AccountNav />
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <TokenSettings initial={list} />
    </AccountFrame>
  );
}
