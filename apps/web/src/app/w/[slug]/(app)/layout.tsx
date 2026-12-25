// Marco de las páginas de trabajo de un workspace (proyecto, tablero): barra lateral con su
// estructura. Abrir un workspace lo hace el activo de la sesión (FLUJO, regla de acceso). Alguien de
// fuera o una dirección inexistente ven la 404 (`loadShell`).
import type { ReactNode } from "react";
import { ActivateWorkspace } from "../../../../components/api/activate-workspace";
import { AppShell } from "../../../../components/shell/app-shell";
import { loadShell } from "../../../../server/shell";

export default async function WorkspaceLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string }>;
  children: ReactNode;
}) {
  const { slug } = await params;
  const shell = await loadShell(slug);
  const { structure } = shell;
  return (
    <>
      <ActivateWorkspace
        workspaceId={structure.workspaceId}
        active={structure.seenActive === structure.workspaceId}
      />
      <AppShell {...shell}>{children}</AppShell>
    </>
  );
}
