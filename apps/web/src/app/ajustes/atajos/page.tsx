// Atajos de teclado (FLUJO, mapa de rutas; DESIGN-SYSTEM §7): activar o desactivar los de una tecla
// y elegir la de «Mover a» (WCAG 2.1.4). Son del dispositivo: la página solo exige sesión y, con
// workspace, va dentro del marco de la app.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ShortcutSettings } from "../../../components/settings/shortcut-settings";
import { AppShell } from "../../../components/shell/app-shell";
import { loadFromApi } from "../../../server/api";
import { loadShell } from "../../../server/shell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shortcuts");
  return { title: t("title") };
}

export default async function ShortcutsPage() {
  const home = await loadFromApi((api) => api.workspaces.home());
  const t = await getTranslations("shortcuts");
  const content = (
    <>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <ShortcutSettings />
    </>
  );
  if (home.to !== "workspace") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-4 p-4 md:p-8">
        {content}
      </main>
    );
  }
  const { structure, workspaces, wsUrl } = await loadShell(home.workspace.slug);
  return (
    <AppShell structure={structure} workspaces={workspaces} wsUrl={wsUrl}>
      {content}
    </AppShell>
  );
}
