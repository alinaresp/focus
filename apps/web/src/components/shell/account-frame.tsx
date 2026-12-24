// Marco de las páginas de la cuenta, que no son de ningún workspace (foco, atajos): el de su inicio o,
// para un guest, el de uno donde esté. Sin ninguno, la página sola.
import type { ReactNode } from "react";
import { FocusProvider } from "../focus/focus-provider";
import { ToastProvider } from "../ui/toast";
import { loadFromApi } from "../../server/api";
import { loadShell } from "../../server/shell";
import { AppShell } from "./app-shell";

export async function accountHome(): Promise<{ slug: string | null; own: string | null }> {
  const home = await loadFromApi((api) => api.workspaces.home());
  if (home.to === "workspace") {
    return { slug: home.workspace.slug, own: home.workspace.workspaceId };
  }
  const [first] = await loadFromApi((api) => api.workspaces.list());
  return { slug: first?.slug ?? null, own: null };
}

export async function AccountFrame({
  slug,
  children,
}: {
  slug: string | null;
  children: ReactNode;
}) {
  if (slug === null) {
    return (
      <ToastProvider>
        <FocusProvider userId={null}>
          <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-4 p-4 md:p-8">
            {children}
          </main>
        </FocusProvider>
      </ToastProvider>
    );
  }
  const { structure, workspaces, wsUrl } = await loadShell(slug);
  return (
    <AppShell structure={structure} workspaces={workspaces} wsUrl={wsUrl}>
      {children}
    </AppShell>
  );
}
