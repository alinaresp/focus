"use client";

// Marco de la app (DESIGN-SYSTEM §5). Desde 1024 px, barra lateral completa de 264 px: selector de
// workspace, «Mis tareas», árbol de proyectos y ajustes. De 768 a 1023 px, barra de iconos de 64 px
// con tooltip y nombre accesible; «Proyectos» abre el árbol en un panel. Por debajo de 768 px, barra
// superior con el selector y el árbol plegable (la navegación inferior llega con su vista). Solo se
// muestran destinos ya entregados: Foco, Buscar y Avisos aparecen en su fase.
import type { WorkspaceStructure } from "@foco/core";
import { FolderTree, ListTodo, Settings, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { HomeLink } from "../api/home-link";
import { ConnectionChip } from "../realtime/connection-chip";
import { RealtimeProvider } from "../realtime/realtime-provider";
import { useLiveShell } from "../realtime/use-live";
import { ToastProvider } from "../ui/toast";
import { usePathname } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { useEscape } from "./use-escape";
import { trashPath } from "./paths";
import { ProjectTree } from "./project-tree";
import { type WorkspaceOption, WorkspaceSwitcher } from "./workspace-switcher";

const navLinkClass =
  "flex min-h-11 items-center gap-2 rounded-control px-2 text-sm hover:bg-muted " +
  "aria-[current=page]:bg-brand-soft aria-[current=page]:font-semibold";
const railButtonClass =
  "inline-flex size-11 items-center justify-center rounded-control text-muted-foreground " +
  "hover:bg-muted hover:text-foreground aria-[current=page]:bg-brand-soft aria-[current=page]:text-foreground " +
  "aria-expanded:bg-brand-soft aria-expanded:text-foreground";

function LiveShell({
  structure,
  workspaces,
}: {
  structure: WorkspaceStructure;
  workspaces: readonly WorkspaceOption[];
}) {
  useLiveShell(structure, workspaces);
  return null;
}

export function AppShell({
  structure,
  workspaces,
  wsUrl,
  children,
}: {
  structure: WorkspaceStructure;
  workspaces: readonly WorkspaceOption[];
  /** WebSocket de tiempo real (`WS_PUBLIC_URL`). */
  wsUrl: string;
  children: ReactNode;
}) {
  const t = useTranslations("shell");
  const pathname = usePathname();
  const panelId = useId();
  const [panel, setPanel] = useState<"rail" | "mobile" | null>(null);
  // Al navegar, el panel se cierra.
  useEffect(() => setPanel(null), [pathname]);
  // Al cerrar un panel, el foco vuelve a su botón: quien navega con teclado no pierde el sitio.
  const railTrigger = useRef<HTMLButtonElement>(null);
  const mobileTrigger = useRef<HTMLButtonElement>(null);
  const closePanel = useCallback(() => {
    setPanel((open) => {
      (open === "rail" ? railTrigger : mobileTrigger).current?.focus();
      return null;
    });
  }, []);
  useEscape(panel !== null, closePanel);

  const current: WorkspaceOption = {
    workspaceId: structure.workspaceId,
    name: structure.name,
    key: structure.key,
    slug: structure.slug,
    role: structure.role,
  };
  const settingsHref = `/w/${encodeURIComponent(structure.slug)}/ajustes/general`;
  const trashHref = trashPath(structure.slug);
  const showSettings = structure.role !== "guest";
  const here = (href: string) => (pathname === href ? "page" : undefined);

  return (
    <RealtimeProvider url={wsUrl}>
      <LiveShell structure={structure} workspaces={workspaces} />
      <ConnectionChip className="fixed top-1 right-4 z-30 hidden md:block" />
      <ToastProvider>
        <div className="flex min-h-dvh">
          <aside className="border-border bg-card hidden w-66 shrink-0 flex-col gap-4 border-r p-3 lg:flex">
            <nav aria-label={t("navLabel")} className="flex flex-1 flex-col gap-4">
              <WorkspaceSwitcher current={current} workspaces={workspaces} />
              <HomeLink className={navLinkClass} aria-current={here("/me")}>
                <ListTodo aria-hidden="true" className="size-5" />
                {t("myTasks")}
              </HomeLink>
              <ProjectTree structure={structure} />
              <Link
                href={trashHref}
                className={`${navLinkClass} mt-auto`}
                aria-current={here(trashHref)}
              >
                <Trash2 aria-hidden="true" className="size-5" />
                {t("trash")}
              </Link>
              {showSettings ? (
                <Link href={settingsHref} className={navLinkClass}>
                  <Settings aria-hidden="true" className="size-5" />
                  {t("settings")}
                </Link>
              ) : null}
            </nav>
          </aside>

          <aside className="border-border bg-card hidden w-16 shrink-0 flex-col items-center gap-2 border-r py-3 md:flex lg:hidden">
            <nav aria-label={t("navLabel")} className="flex flex-1 flex-col items-center gap-2">
              <WorkspaceSwitcher current={current} workspaces={workspaces} compact />
              <HomeLink
                className={railButtonClass}
                aria-label={t("myTasks")}
                title={t("myTasks")}
                aria-current={here("/me")}
              >
                <ListTodo aria-hidden="true" className="size-5" />
              </HomeLink>
              <button
                type="button"
                className={railButtonClass}
                aria-label={t("projects")}
                title={t("projects")}
                ref={railTrigger}
                aria-expanded={panel === "rail"}
                aria-controls={`${panelId}-rail`}
                onClick={() => setPanel(panel === "rail" ? null : "rail")}
              >
                <FolderTree aria-hidden="true" className="size-5" />
              </button>
              <Link
                href={trashHref}
                className={`${railButtonClass} mt-auto`}
                aria-label={t("trash")}
                title={t("trash")}
                aria-current={here(trashHref)}
              >
                <Trash2 aria-hidden="true" className="size-5" />
              </Link>
              {showSettings ? (
                <Link
                  href={settingsHref}
                  className={railButtonClass}
                  aria-label={t("settings")}
                  title={t("settings")}
                >
                  <Settings aria-hidden="true" className="size-5" />
                </Link>
              ) : null}
            </nav>
          </aside>
          {panel === "rail" ? (
            <div
              id={`${panelId}-rail`}
              className="border-border bg-card fixed inset-y-0 left-16 z-20 hidden w-66 flex-col gap-2 overflow-y-auto border-r p-3 md:flex lg:hidden"
            >
              <button
                type="button"
                className={`${railButtonClass} self-end`}
                aria-label={t("hideProjects")}
                onClick={closePanel}
              >
                <X aria-hidden="true" className="size-5" />
              </button>
              <ProjectTree structure={structure} />
            </div>
          ) : null}

          <div className="flex min-w-0 flex-1 flex-col">
            <header className="border-border bg-card flex flex-col gap-2 border-b p-2 md:hidden">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <WorkspaceSwitcher current={current} workspaces={workspaces} />
                </div>
                <ConnectionChip />
                <button
                  type="button"
                  className={railButtonClass}
                  aria-label={panel === "mobile" ? t("hideProjects") : t("showProjects")}
                  ref={mobileTrigger}
                  aria-expanded={panel === "mobile"}
                  aria-controls={`${panelId}-movil`}
                  onClick={() => setPanel(panel === "mobile" ? null : "mobile")}
                >
                  <FolderTree aria-hidden="true" className="size-5" />
                </button>
              </div>
              {panel === "mobile" ? (
                <nav
                  id={`${panelId}-movil`}
                  aria-label={t("navLabel")}
                  className="flex flex-col gap-2"
                >
                  <HomeLink className={navLinkClass} aria-current={here("/me")}>
                    <ListTodo aria-hidden="true" className="size-5" />
                    {t("myTasks")}
                  </HomeLink>
                  <ProjectTree structure={structure} />
                  <Link href={trashHref} className={navLinkClass} aria-current={here(trashHref)}>
                    <Trash2 aria-hidden="true" className="size-5" />
                    {t("trash")}
                  </Link>
                  {showSettings ? (
                    <Link href={settingsHref} className={navLinkClass}>
                      <Settings aria-hidden="true" className="size-5" />
                      {t("settings")}
                    </Link>
                  ) : null}
                </nav>
              ) : null}
            </header>
            <main className="mx-auto flex w-full max-w-[1600px] min-w-0 flex-1 flex-col gap-4 p-4 md:p-8">
              {children}
            </main>
          </div>
        </div>
      </ToastProvider>
    </RealtimeProvider>
  );
}
