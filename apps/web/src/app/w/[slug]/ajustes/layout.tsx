// Marco de los ajustes del workspace (FLUJO §5): su nombre, las secciones y la vuelta al inicio.
// Un guest, alguien de fuera o una dirección inexistente ven la 404 (`settingsFor`).
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";
import { ActivateWorkspace } from "../../../../components/api/activate-workspace";
import { SettingsNav } from "../../../../components/settings/settings-nav";
import { homePath } from "../../../../components/shell/paths";
import { settingsFor } from "../../../../server/workspace-settings";

export default async function SettingsLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string }>;
  children: ReactNode;
}) {
  const { slug } = await params;
  const settings = await settingsFor(slug);
  const t = await getTranslations("settings");
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 p-4 md:p-8">
      {/* Abrir los ajustes de un workspace lo hace el activo (FLUJO, regla de acceso). */}
      <ActivateWorkspace
        workspaceId={settings.workspaceId}
        active={settings.seenActive === settings.workspaceId}
      />
      <div className="flex flex-col gap-1">
        <p className="text-muted-foreground text-sm font-semibold wrap-anywhere" data-user-content>
          {settings.name}
        </p>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <Link
          href={homePath(settings.slug)}
          className="text-link inline-flex min-h-11 items-center self-start underline"
        >
          {t("toMyTasks")}
        </Link>
      </div>
      <SettingsNav slug={settings.slug} ownership={settings.allowed.transfer} />
      {children}
    </main>
  );
}
