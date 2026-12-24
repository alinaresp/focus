// De lo que se escribe a lo que hay: proyectos, carpetas, tableros, columnas, tags y personas por su
// nombre, su dirección o su id. Un nombre que vale para dos cosas no se adivina: se dice cuáles son.
import { CliError, EXIT } from "./errors";
import { plain } from "./output";
import type { Outputs, Session } from "./session";

export type Structure = Outputs["workspaces"]["structure"];
export type Project = Structure["projects"][number];

export interface Board {
  boardId: string;
  slug: string;
  name: string;
  folder: { folderId: string; name: string } | null;
  project: { projectId: string; slug: string; name: string; archived: boolean };
}

/** Mayúsculas, espacios y la forma de codificar los acentos no cuentan. */
export const same = (text: string) => plain(text.normalize("NFC")).toLocaleLowerCase("es");

export const quoted = (text: string): string => `«${plain(text)}»`;

interface Named {
  id: string;
  name: string;
  slug?: string;
  /** Cómo escribirlo para que no haya duda. */
  full?: string;
}

/** El que se llama así. `what` lleva su artículo: «el tablero», «la columna». */
export function pick<T>(
  items: readonly T[],
  typed: string,
  what: string,
  describe: (item: T) => Named,
  options: { list?: boolean } = {},
): T {
  const wanted = same(typed);
  const known = items.map((item) => ({ item, ...describe(item) }));
  const exact = known.filter(({ id }) => id === typed.trim());
  const named = known.filter(
    ({ name, slug, full }) =>
      same(name) === wanted ||
      slug === wanted ||
      (full !== undefined && same(full) === wanted.replaceAll(/\s*\/\s*/g, "/")),
  );
  const found = exact.length > 0 ? exact : named;
  if (found.length > 1) {
    const choices = found.map(({ full, id }) => quoted(full ?? id)).join(", ");
    throw new CliError(
      EXIT.usage,
      `Hay más de un resultado para ${what} ${quoted(typed)}: ${choices}. Usa uno de ellos o su id.`,
      "ambiguous",
    );
  }
  const [only] = found;
  if (only === undefined) {
    const choices =
      options.list === true && known.length > 0
        ? ` Hay: ${known.map(({ name }) => plain(name)).join(", ")}.`
        : "";
    throw new CliError(
      EXIT.notFound,
      `No existe ${what} ${quoted(typed)} o no tienes acceso.${choices}`,
      "not_found",
    );
  }
  return only.item;
}

const noWorkspace = () =>
  new CliError(
    EXIT.usage,
    "No hay workspace activo. Elige uno con «foco workspace use».",
    "workspace_missing",
  );

/** El id del workspace activo, que un token sin `read` también puede saber. */
export async function workspaceIdOf(session: Session): Promise<string> {
  const { workspaceId } = await session.current();
  if (workspaceId === null) throw noWorkspace();
  return workspaceId;
}

/** El workspace activo con su estructura. */
export async function structureOf(session: Session, signal?: AbortSignal): Promise<Structure> {
  const key = session.workspace;
  if (key === null) throw noWorkspace();
  const missing = `No existe el workspace ${key} o no tienes acceso.`;
  const options = signal ? { signal } : {};
  const list = await session.read((api) => api.workspaces.list.query(undefined, options), missing);
  const slug = list.find((workspace) => workspace.key === key)?.slug;
  if (slug === undefined) throw new CliError(EXIT.notFound, missing, "not_found");
  return session.read((api) => api.workspaces.structure.query({ slug }, options), missing);
}

export const boardsOf = (structure: Structure): Board[] =>
  structure.projects.flatMap(({ folders, boards, ...project }) => [
    ...boards.map((board) => ({ ...board, folder: null, project })),
    ...folders.flatMap(({ boards: inside, ...folder }) =>
      inside.map((board) => ({ ...board, folder, project })),
    ),
  ]);

export const projectBy = (structure: Structure, typed: string): Project =>
  pick(structure.projects, typed, "el proyecto", (project) => ({
    id: project.projectId,
    name: project.name,
    slug: project.slug,
  }));

/** Por nombre, o `proyecto/tablero` si el nombre se repite. */
export const boardBy = (boards: readonly Board[], typed: string): Board =>
  pick(boards, typed, "el tablero", (board) => ({
    id: board.boardId,
    name: board.name,
    slug: board.slug,
    full: `${board.project.name}/${board.name}`,
  }));

/** Lo mismo entre lo que sale en los listados: lo archivado, no (PRD §7.1). */
function listed<T>(all: readonly T[], live: readonly T[], find: (from: readonly T[]) => T): T {
  try {
    return find(live);
  } catch (error) {
    if (!(error instanceof CliError) || error.exitCode !== EXIT.notFound) throw error;
    find(all);
    throw new CliError(
      EXIT.notFound,
      "Está en un proyecto archivado, que no sale en los listados.",
      "project_archived",
    );
  }
}

const isLive = ({ archived }: { archived: boolean }) => !archived;
export const liveProjects = (structure: Structure): Project[] => structure.projects.filter(isLive);
export const liveBoards = (structure: Structure): Board[] =>
  boardsOf(structure).filter(({ project }) => isLive(project));

export const listedProject = (structure: Structure, typed: string): Project =>
  listed(structure.projects, liveProjects(structure), (projects) =>
    projectBy({ ...structure, projects: [...projects] }, typed),
  );
export const listedBoard = (structure: Structure, typed: string, projectId?: string): Board => {
  const inside = ({ project }: Board) => projectId === undefined || project.projectId === projectId;
  return listed(
    boardsOf(structure).filter(inside),
    liveBoards(structure).filter(inside),
    (boards) => boardBy(boards, typed),
  );
};

export const columnBy = <T extends { name: string }>(
  columns: readonly T[],
  typed: string,
  id: (column: T) => string,
): T =>
  pick(columns, typed, "la columna", (column) => ({ id: id(column), name: column.name }), {
    list: true,
  });

export const personBy = <T extends { userId: string; handle: string }>(
  people: readonly T[],
  typed: string,
): T =>
  pick(people, typed.trim().replace(/^@/, ""), "la persona", (person) => ({
    id: person.userId,
    name: person.handle,
  }));

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
/** Un id ya dice lo que es: no hace falta leer nada para usarlo. */
export const isId = (typed: string): boolean => UUID.test(typed.trim());
