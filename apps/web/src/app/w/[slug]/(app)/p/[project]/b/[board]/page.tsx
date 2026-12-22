// Tablero (FLUJO §7): su ruta y su nombre. Las columnas y tarjetas llegan con la vista de tablero
// (F1-T12). Un tablero fuera de la estructura visible es la 404 normal.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { projectPath } from "../../../../../../../../components/shell/paths";
import { loadShell } from "../../../../../../../../server/shell";

interface Params {
  params: Promise<{ slug: string; project: string; board: string }>;
}

async function boardOf({ params }: Params) {
  const { slug, project, board } = await params;
  const { structure } = await loadShell(slug);
  const inProject = structure.projects.find((p) => p.slug === project);
  const found = inProject
    ? [...inProject.boards, ...inProject.folders.flatMap((folder) => folder.boards)].find(
        (b) => b.slug === board,
      )
    : undefined;
  if (inProject === undefined || found === undefined) notFound();
  return { structure, project: inProject, board: found };
}

export async function generateMetadata(props: Params): Promise<Metadata> {
  const { board } = await boardOf(props);
  const t = await getTranslations("board");
  return { title: t("title", { name: board.name }) };
}

export default async function BoardPage(props: Params) {
  const { structure, project, board } = await boardOf(props);
  const t = await getTranslations("board");
  return (
    <>
      <nav aria-label={t("breadcrumb")}>
        <Link
          href={projectPath(structure.slug, project.slug)}
          className="text-link inline-flex min-h-11 items-center text-sm underline wrap-anywhere"
        >
          <span data-user-content>{project.name}</span>
        </Link>
      </nav>
      <h1 className="text-2xl font-semibold wrap-anywhere" data-user-content>
        {board.name}
      </h1>
    </>
  );
}
