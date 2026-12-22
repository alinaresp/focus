// Mis tareas, el inicio tras entrar (FLUJO, mapa de rutas). En F0, vacía: el nombre del workspace
// activo. Quien no tiene workspace propio va a crear uno o a lo compartido, según `core`.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonClass } from "../../components/ui/button";
import { ActivateWorkspace } from "../../components/api/activate-workspace";
import { AppShell } from "../../components/shell/app-shell";
import { loadFromApi } from "../../server/api";
import { loadShell } from "../../server/shell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("myTasks");
  return { title: t("title") };
}

export default async function MyTasksPage() {
  const home = await loadFromApi((api) => api.workspaces.home());
  if (home.to === "create") redirect("/w/nuevo");
  if (home.to === "shared") redirect("/compartido");
  if (home.to === "invitation") redirect(`/invitacion/${encodeURIComponent(home.invitationId)}`);
  const t = await getTranslations("myTasks");
  const { structure, workspaces } = await loadShell(home.workspace.slug);
  return (
    <AppShell structure={structure} workspaces={workspaces}>
      {home.activate ? (
        <ActivateWorkspace workspaceId={home.workspace.workspaceId} expected={home.seenActive} />
      ) : null}
      <p className="text-muted-foreground text-sm font-semibold wrap-anywhere" data-user-content>
        {home.workspace.name}
      </p>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-muted-foreground">{t("empty")}</p>
      <Link
        href={`/w/${encodeURIComponent(home.workspace.slug)}/ajustes/general`}
        className={buttonClass("secondary", "self-start")}
      >
        {t("settings")}
      </Link>
      <Link href="/ajustes/atajos" className={buttonClass("ghost", "self-start")}>
        {t("shortcuts")}
      </Link>
    </AppShell>
  );
}
