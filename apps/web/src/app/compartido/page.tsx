// Compartido conmigo (FLUJO, mapa de rutas): el inicio de un guest. Antes de F3, vacía.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { loadFromApi } from "../../server/api";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shared");
  return { title: t("title") };
}

export default async function SharedPage() {
  // Solo comprueba la sesión: sin ella, a entrar y volver aquí.
  await loadFromApi("/compartido", (api) => api.workspaces.home());
  const t = await getTranslations("shared");
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-4 p-4 md:p-8">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-muted-foreground">{t("empty")}</p>
    </main>
  );
}
