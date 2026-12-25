// Crear workspace (FLUJO §2). Solo para cuentas verificadas de la lista permitida; para el resto,
// la página no existe (404), como la opción.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccountShell } from "../../../components/account/account-shell";
import { SignOutButton } from "../../../components/account/sign-out-button";
import { buttonClass } from "../../../components/ui/button";
import { loadFromApi } from "../../../server/api";
import { server } from "../../../server/services";
import { NewWorkspaceForm } from "./new-workspace-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("newWorkspace");
  return { title: t("title") };
}

export default async function NewWorkspacePage() {
  const { allowed, home } = await loadFromApi(async (api) => ({
    ...(await api.workspaces.canCreate()),
    home: await api.workspaces.home(),
  }));
  if (!allowed) notFound();
  const t = await getTranslations("newWorkspace");
  return (
    <AccountShell title={t("title")}>
      <NewWorkspaceForm host={new URL(server().env.APP_URL).host} />
      {home.to === "workspace" ? (
        <Link href="/me" className={buttonClass("ghost")}>
          {t("back")}
        </Link>
      ) : (
        // Sin workspace no hay marco con el menú de la cuenta: la salida está aquí.
        <SignOutButton />
      )}
    </AccountShell>
  );
}
