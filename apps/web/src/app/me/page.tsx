// Mis tareas, el inicio tras entrar (FLUJO §6): las tareas del workspace activo asignadas a quien
// mira; con `?w=<slug>`, las de ese workspace, que pasa a ser el activo. Quien no tiene workspace
// propio va a crear uno o a lo compartido, según `core`.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { boardLinks } from "../../components/shell/boards";
import { FocusToday } from "../../components/focus/focus-today";
import { MyTasksView } from "../../components/my-tasks/my-tasks-view";
import { buttonClass } from "../../components/ui/button";
import { ActivateWorkspace } from "../../components/api/activate-workspace";
import { AppShell } from "../../components/shell/app-shell";
import { loadFromApi } from "../../server/api";
import { loadShell, SLUG_MAX } from "../../server/shell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("myTasks");
  return { title: t("title") };
}

export default async function MyTasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { w } = await searchParams;
  // Uno más largo de lo que admite un workspace no es de nadie: como si no viniera.
  const asked = typeof w === "string" && w.length <= SLUG_MAX ? w : undefined;
  const home = await loadFromApi((api) =>
    api.workspaces.home(asked === undefined ? undefined : { slug: asked }),
  );
  if (home.to === "create") redirect("/w/nuevo");
  if (home.to === "shared") redirect("/compartido");
  if (home.to === "invitation") redirect(`/invitacion/${encodeURIComponent(home.invitationId)}`);
  const t = await getTranslations("myTasks");
  const { workspaceId, slug } = home.workspace;
  const [shell, mine] = await Promise.all([
    loadShell(slug),
    loadFromApi((api) => api.tasks.mine({ workspaceId })),
  ]);
  return (
    <AppShell {...shell}>
      {slug === asked ? (
        // Pedido en la dirección es lo que se quiere, aunque ya lo sea: el cambio a otro que pidió la
        // página anterior puede estar aún en camino.
        <ActivateWorkspace workspaceId={workspaceId} />
      ) : home.activate ? (
        // Sin pedirlo, solo si nadie lo cambió entretanto.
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
        boards={boardLinks(shell.structure)}
        firstProject={shell.structure.projects.length === 0 && shell.structure.allowed.create}
        initial={mine}
      />
      <FocusToday workspaceId={workspaceId} />
    </AppShell>
  );
}
