// La papelera del workspace (FLUJO §11): lo que quien mira puede leer hoy, con «Restaurar».
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TrashView } from "../../../../../components/trash/trash-view";
import { loadFromApi } from "../../../../../server/api";
import { loadShell } from "../../../../../server/shell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("trash");
  return { title: t("title") };
}

export default async function TrashPage({ params }: { params: Promise<{ slug: string }> }) {
  const { structure } = await loadShell((await params).slug);
  const { workspaceId } = structure;
  const initial = await loadFromApi((api) => api.trash.list({ workspaceId }));
  const t = await getTranslations("trash");
  return (
    <>
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <TrashView key={workspaceId} workspaceId={workspaceId} initial={initial} />
    </>
  );
}
