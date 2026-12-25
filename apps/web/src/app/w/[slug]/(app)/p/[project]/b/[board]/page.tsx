// Tablero (FLUJO §7): su ruta, su nombre y la vista que pide la URL, de columnas o de lista. Un
// tablero fuera de la estructura visible es la 404 normal; un parámetro que no se entiende se ignora.
import { boardChannel } from "@foco/core/realtime-protocol";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonClass } from "../../../../../../../../components/ui/button";
import { BoardView } from "../../../../../../../../components/board/board-view";
import { ViewSwitch } from "../../../../../../../../components/board/view-switch";
import { ListView } from "../../../../../../../../components/list/list-view";
import { listQuery, loadBoardParams } from "../../../../../../../../components/list/params";
import { Presence } from "../../../../../../../../components/realtime/presence";
import { boardPath, projectPath } from "../../../../../../../../components/shell/paths";
import { loadFromApi } from "../../../../../../../../server/api";
import { loadShell } from "../../../../../../../../server/shell";

interface Params {
  params: Promise<{ slug: string; project: string; board: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function boardOf({ params }: Pick<Params, "params">) {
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
  const { boardId } = board;
  const search = await loadBoardParams(props.searchParams);
  const view = search.vista ?? "board";
  // Los filtros se comprueban con lo que quien mira puede elegir antes de pedir nada.
  const loaded = await loadFromApi(async (api) => {
    if (view === "board") return { list: await api.tasks.list({ boardId }), filters: null };
    const options = await api.tasks.filters({ boardId });
    const query = listQuery(search, options);
    return { list: await api.tasks.list({ boardId, query }), filters: { options, query } };
  });
  return (
    <>
      <nav aria-label={t("breadcrumb")}>
        <Link
          href={projectPath(structure.slug, project.slug)}
          prefetch={false}
          className="text-link inline-flex min-h-11 min-w-11 items-center text-sm underline wrap-anywhere"
        >
          <span data-user-content>{project.name}</span>
        </Link>
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold wrap-anywhere" data-user-content>
          {board.name}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Presence channel={boardChannel(boardId)} />
          {/* En móvil está en Mis tareas, a la que un guest no llega. */}
          <Link
            href="/ajustes/atajos"
            className={buttonClass("ghost", structure.role === "guest" ? "" : "max-md:hidden")}
          >
            {t("shortcutsLink")}
          </Link>
        </div>
      </div>
      <ViewSwitch
        href={boardPath(structure.slug, project.slug, board.slug)}
        view={view}
        inBottomNav={structure.role !== "guest"}
      />
      {loaded.filters === null ? (
        <BoardView boardId={boardId} initial={loaded.list} />
      ) : (
        <ListView
          boardId={boardId}
          initial={loaded.list}
          initialQuery={loaded.filters.query}
          initialOptions={loaded.filters.options}
        />
      )}
    </>
  );
}
