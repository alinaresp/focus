// `/t/<clave>`: la tarea a pantalla completa, su enlace canónico (FLUJO §9). Se resuelve en su
// workspace, que pasa a ser el activo si no lo era; sin acceso, la 404 normal
// (can.resource-workspace-not-active). Desde el tablero, la misma ruta se abre como panel
// (`@panel` del tablero).
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ActivateWorkspace } from "../../../components/api/activate-workspace";
import { AppShell } from "../../../components/shell/app-shell";
import { TaskView } from "../../../components/task/task-view";
import { UnsavedProvider } from "../../../components/task/unsaved";
import { loadShell } from "../../../server/shell";
import { loadTask } from "../../../server/task";

interface Params {
  params: Promise<{ key: string }>;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const task = await loadTask((await params).key);
  const t = await getTranslations("task");
  return { title: t("pageTitle", { key: task.key, title: task.title }) };
}

export default async function TaskPage({ params }: Params) {
  const task = await loadTask((await params).key);
  const { structure, workspaces, wsUrl } = await loadShell(task.workspace.slug);
  return (
    <>
      {structure.seenActive === structure.workspaceId ? null : (
        <ActivateWorkspace workspaceId={structure.workspaceId} />
      )}
      <AppShell structure={structure} workspaces={workspaces} wsUrl={wsUrl}>
        <div className="w-full max-w-3xl">
          <UnsavedProvider key={task.taskId}>
            <TaskView initial={task} heading="h1" />
          </UnsavedProvider>
        </div>
      </AppShell>
    </>
  );
}
