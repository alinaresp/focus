// Marco de las páginas de la cuenta, que no son de ningún workspace (foco, atajos): el de su inicio o,
// para un guest, el de uno donde esté. Sin ninguno, la página con el menú de la cuenta.
import type { ReactNode } from "react";
import { FocusProvider } from "../focus/focus-provider";
import { ToastProvider } from "../ui/toast";
import { loadFromApi } from "../../server/api";
import { loadShell } from "../../server/shell";
import { AccountMenu } from "./account-menu";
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
    const account = await loadFromApi((api) => api.session.account());
    return (
      <ToastProvider>
        <FocusProvider userId={null}>
          <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col p-4 md:p-8">
            <header className="flex justify-end">
              <AccountMenu account={account} place="header" />
            </header>
            <main className="flex flex-1 flex-col gap-4">{children}</main>
          </div>
        </FocusProvider>
      </ToastProvider>
    );
  }
  return <AppShell {...await loadShell(slug)}>{children}</AppShell>;
}
