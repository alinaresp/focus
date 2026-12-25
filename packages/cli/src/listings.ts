// Los listados del CLI y del servidor MCP: los mismos datos, que uno pinta en tablas y el otro da en
// JSON. Lo archivado no sale (PRD §7.1).
import type { DueChoice } from "./fields";
import {
  type Board,
  boardsOf,
  listedBoard,
  listedProject,
  liveBoards,
  liveProjects,
  same,
  type Structure,
  structureOf,
  workspaceIdOf,
} from "./refs";
import type { Outputs, Session } from "./session";
import type { Task } from "./task-ref";

export async function workspaceRows(session: Session) {
  // Sin workspace: si el activo ya no vale, esta es la lista con la que elegir otro.
  const list = await session.within(null).read((api) => api.workspaces.list.query());
  return list.map(({ key, name, role }) => ({
    key,
    name,
    role,
    active: key === session.workspace,
  }));
}

export function projectRows(structure: Structure) {
  const counted = boardsOf(structure);
  return liveProjects(structure).map(({ projectId, slug, name }) => ({
    projectId,
    slug,
    name,
    boards: counted.filter((board) => board.project.projectId === projectId).length,
  }));
}

export function folderRows(structure: Structure, project?: string) {
  const within =
    project === undefined ? liveProjects(structure) : [listedProject(structure, project)];
  return within.flatMap(({ name: inside, folders }) =>
    folders.map(({ folderId, name, boards }) => ({
      folderId,
      name,
      project: inside,
      boards: boards.length,
    })),
  );
}

export function boardRows(structure: Structure, project?: string) {
  const only = project === undefined ? null : listedProject(structure, project).projectId;
  return liveBoards(structure)
    .filter(({ project: { projectId } }) => only === null || projectId === only)
    .map(({ boardId, slug, name, folder, project: inside }) => ({
      boardId,
      slug,
      name,
      folder: folder?.name ?? null,
      project: inside.name,
    }));
}

interface Row {
  taskId: string;
  key: string;
  title: string;
  column: string | null;
  board: string | null;
  project: string | null;
  priority: string;
  startDate: string | null;
  startTime: string | null;
  dueDate: string | null;
  dueTime: string | null;
  dueGroup: Task["dueGroup"];
  estimateMinutes: number | null;
  assignees: string[];
}

type Listed = Outputs["tasks"]["list"]["tasks"][number];

const rowOf = (
  task: Listed,
  people: readonly { userId: string; handle: string }[],
  place: { column: string | null; board: Board | undefined },
): Row => ({
  taskId: task.id,
  key: task.key,
  title: task.title,
  column: place.column,
  board: place.board?.name ?? null,
  project: place.board?.project.name ?? null,
  priority: task.priority,
  startDate: task.startDate,
  startTime: task.startTime,
  dueDate: task.dueDate,
  dueTime: task.dueTime,
  dueGroup: task.dueGroup,
  estimateMinutes: task.estimateMinutes,
  assignees: people
    .filter(({ userId }) => task.assigneeIds.includes(userId))
    .map(({ handle }) => handle),
});

type TrashPage = Outputs["trash"]["list"];
/** Lo que hay en la papelera del workspace y se puede leer: llega por páginas, y se deja de pedir al
 * pasar de `most`. */
export async function trashRows(session: Session, most = Number.POSITIVE_INFINITY) {
  const workspaceId = await workspaceIdOf(session);
  const read = (cursor: string | null): Promise<TrashPage> =>
    session.read((api) => api.trash.list.query({ workspaceId, cursor }));
  let page = await read(null);
  const { timeZone, tasks } = page;
  while (page.next !== null && tasks.length <= most) {
    page = await read(page.next);
    tasks.push(...page.tasks);
  }
  return { tasks, timeZone, truncated: page.next !== null };
}

type MinePage = Outputs["tasks"]["mine"];
type Mine = { task: MinePage["groups"]["today"][number]; people: MinePage["people"] };

/** Da a `take` mis tareas según se leen: cada grupo llega por páginas. No pide otra página si ya hay
 * bastantes (`enough`), y entonces devuelve `true`. */
async function mine(
  session: Session,
  { workspaceId, due }: { workspaceId: string; due: DueChoice | undefined },
  take: (found: Mine[]) => void,
  enough: () => boolean,
): Promise<boolean> {
  const first = await session.read((api) =>
    api.tasks.mine.query({ workspaceId, ...(due === undefined ? {} : { group: due }) }),
  );
  for (const group of ["overdue", "today", "week", "later", "none"] as const) {
    let page = first;
    let seen = 0;
    for (;;) {
      const { people } = page;
      take(page.groups[group].map((task) => ({ task, people })));
      seen += page.groups[group].length;
      if (!page.more[group]) break;
      if (enough()) return true;
      const offset = seen;
      page = await session.read((api) => api.tasks.mine.query({ workspaceId, group, offset }));
    }
  }
  return false;
}

export interface TaskFilters {
  mine?: boolean | undefined;
  due?: DueChoice | undefined;
  column?: string | undefined;
  board?: string | undefined;
  project?: string | undefined;
}

/**
 * Las tareas que cumplen los filtros; `truncated` si alguna no cabía en lo que da el servidor o si se
 * dejó de leer al pasar de `most`.
 */
export async function taskRows(
  session: Session,
  options: TaskFilters,
  most = Number.POSITIVE_INFINITY,
) {
  const structure = await structureOf(session);
  const project =
    options.project === undefined ? undefined : listedProject(structure, options.project);
  const chosen =
    options.board === undefined
      ? undefined
      : listedBoard(structure, options.board, project?.projectId);
  const live = liveBoards(structure);
  const within =
    chosen === undefined
      ? live.filter((board) => !project || board.project.projectId === project.projectId)
      : [chosen];
  const wanted = options.column;
  const isWanted = (id: string | null, name: string) =>
    wanted === undefined || id === wanted.trim() || same(name) === same(wanted);

  const rows: Row[] = [];
  const enough = () => rows.length > most;
  let truncated = false;
  if (options.mine === true) {
    const everywhere = project === undefined && chosen === undefined;
    const take = (page: Mine[]) => {
      const found = page.filter(
        ({ task: { boardId, columnId, columnName } }) =>
          (everywhere || within.some((board) => board.boardId === boardId)) &&
          isWanted(columnId, columnName),
      );
      rows.push(
        ...found.map(({ task: item, people }) =>
          rowOf(item, people, {
            column: item.columnName,
            board: live.find((board) => board.boardId === item.boardId),
          }),
        ),
      );
    };
    const { workspaceId } = structure;
    truncated = await mine(session, { workspaceId, due: options.due }, take, enough);
  } else {
    // De cuatro en cuatro: un workspace con muchos tableros no agota el cupo de golpe.
    for (let i = 0; i < within.length; i += 4) {
      if (enough()) {
        truncated = true;
        break;
      }
      const lists = await Promise.all(
        within.slice(i, i + 4).map(async (board) => {
          const ask = (columnIds: string[]) =>
            session.read((api) =>
              api.tasks.list.query({
                boardId: board.boardId,
                query: {
                  includeSubtasks: true,
                  ...(options.due === undefined ? {} : { due: [options.due] }),
                  ...(columnIds.length === 0 ? {} : { columnIds }),
                },
              }),
            );
          const list = await ask([]);
          const ids = list.columns.filter(({ id, name }) => isWanted(id, name));
          // Con el tablero cortado, lo de esa columna pudo quedar fuera: se pide solo ella.
          return list.truncated && wanted !== undefined && ids.length > 0
            ? { board, list: await ask(ids.map(({ id }) => id)) }
            : { board, list };
        }),
      );
      for (const { board, list } of lists) {
        const names = new Map(list.columns.map(({ id, name }) => [id, name]));
        const found = list.tasks
          .map((item) => ({ item, column: names.get(item.columnId ?? "") ?? null }))
          .filter(({ item, column }) => isWanted(item.columnId, column ?? ""));
        truncated ||= list.truncated && (wanted === undefined || found.length > 0);
        rows.push(...found.map(({ item, column }) => rowOf(item, list.people, { column, board })));
      }
    }
  }
  return { tasks: rows, truncated };
}
