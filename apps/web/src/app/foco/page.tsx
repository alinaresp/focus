// Foco (FLUJO §12): la sesión de la cuenta, la misma en todos sus workspaces.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FocusScreen } from "../../components/focus/focus-screen";
import { AccountFrame, accountHome } from "../../components/shell/account-frame";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("focus");
  return { title: t("title") };
}

export default async function FocusPage() {
  const { slug, workspaceId } = await accountHome();
  const t = await getTranslations("focus");
  return (
    <AccountFrame slug={slug}>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <FocusScreen workspaceId={workspaceId} />
    </AccountFrame>
  );
}
