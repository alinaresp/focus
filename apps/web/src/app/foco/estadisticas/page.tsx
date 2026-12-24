// Estadísticas de foco de la cuenta en todos sus workspaces (FLUJO §12).
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FocusStatsView } from "../../../components/focus/focus-stats";
import { AccountFrame, accountHome } from "../../../components/shell/account-frame";
import { loadFromApi } from "../../../server/api";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("focusStats");
  return { title: t("title") };
}

export default async function FocusStatsPage() {
  const [{ slug }, workspaces] = await Promise.all([
    accountHome(),
    loadFromApi((api) => api.workspaces.list()),
  ]);
  const t = await getTranslations("focusStats");
  return (
    <AccountFrame slug={slug}>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <FocusStatsView
        workspaces={workspaces.map(({ workspaceId, name }) => ({ workspaceId, name }))}
      />
    </AccountFrame>
  );
}
