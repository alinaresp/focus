// Proyecto (FLUJO, mapa de rutas): sus carpetas y tableros. Un proyecto que no está en la estructura
// que `core` deja ver a quien mira es la 404 normal, exista o no.
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { boardPath } from "../../../../../../components/shell/paths";
import { loadShell } from "../../../../../../server/shell";

interface Params {
  params: Promise<{ slug: string; project: string }>;
}

async function projectOf({ params }: Params) {
  const { slug, project } = await params;
  const { structure } = await loadShell(slug);
  const found = structure.projects.find((p) => p.slug === project);
  if (found === undefined) notFound();
  return { structure, project: found };
}

export async function generateMetadata(props: Params): Promise<Metadata> {
  const { project } = await projectOf(props);
  const t = await getTranslations("project");
  return { title: t("title", { name: project.name }) };
}

export default async function ProjectPage(props: Params) {
  const { structure, project } = await projectOf(props);
  const t = await getTranslations("project");
  const groups = [
    ...project.folders.map((folder) => ({
      key: folder.folderId,
      name: folder.name,
      boards: folder.boards,
    })),
    ...(project.boards.length > 0
      ? [{ key: "sin-carpeta", name: null, boards: project.boards }]
      : []),
  ];
  return (
    <>
      <h1 className="text-2xl font-semibold wrap-anywhere" data-user-content>
        {project.name}
      </h1>
      {project.archived ? <p className="text-muted-foreground">{t("archived")}</p> : null}
      <h2 className="text-lg font-semibold">{t("boards")}</h2>
      {groups.length === 0 ? <p className="text-muted-foreground">{t("empty")}</p> : null}
      {groups.map((group) => (
        <section key={group.key} className="flex flex-col gap-2">
          {group.name === null ? null : (
            <h3
              className="text-muted-foreground text-sm font-semibold wrap-anywhere"
              data-user-content
            >
              {group.name}
            </h3>
          )}
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {group.boards.map((board) => (
              <li key={board.boardId}>
                <Link
                  href={boardPath(structure.slug, project.slug, board.slug)}
                  prefetch={false}
                  className="border-border bg-card hover:border-primary flex min-h-12 items-center rounded-surface border p-3 font-semibold"
                >
                  <span className="wrap-anywhere" data-user-content>
                    {board.name}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
