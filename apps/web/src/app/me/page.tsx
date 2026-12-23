// Mis tareas, el inicio tras entrar (FLUJO §6): las tareas del workspace activo asignadas a quien
// mira. Quien no tiene workspace propio va a crear uno o a lo compartido, según `core`.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { boardPath } from "../../components/shell/paths";
import { MyTasksView } from "../../components/my-tasks/my-tasks-view";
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
  const { workspaceId, slug } = home.workspace;
  const [{ structure, workspaces, wsUrl }, mine] = await Promise.all([
    loadShell(slug),
    loadFromApi((api) => api.tasks.mine({ workspaceId })),
  ]);
  const boards = structure.projects
    .filter((project) => !project.archived)
    .flatMap((project) =>
      [...project.boards, ...project.folders.flatMap((folder) => folder.boards)].map((board) => ({
        path: boardPath(slug, project.slug, board.slug),
        name: board.name,
      })),
    );
  return (
    <AppShell structure={structure} workspaces={workspaces} wsUrl={wsUrl}>
      {home.activate ? (
        <ActivateWorkspace workspaceId={workspaceId} expected={home.seenActive} />
      ) : null}
      <p className="text-muted-foreground text-sm font-semibold wrap-anywhere" data-user-content>
        {home.workspace.name}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <Link href="/ajustes/atajos" className={buttonClass("ghost")}>
          {t("shortcuts")}
        </Link>
      </div>
      <MyTasksView
        key={workspaceId}
        workspaceId={workspaceId}
        slug={slug}
        boards={boards}
        initial={mine}
      />
    </AppShell>
  );
}
