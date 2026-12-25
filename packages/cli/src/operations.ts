// Lo que el CLI y el servidor MCP cambian: buscar lo que se nombra, pedirlo a la API y decir cómo ha
// quedado. Cómo se escribe y cómo se enseña es cosa de cada uno.
import { CliError, EXIT, fromReason } from "./errors";
import type { Fields } from "./fields";
import {
  boardBy,
  boardsOf,
  columnBy,
  isId,
  liveBoards,
  personBy,
  pick,
  projectBy,
  same,
  structureOf,
  workspaceIdOf,
} from "./refs";
import type { Session } from "./session";
import { editable, forTask, getTask, noTask, type Task } from "./task-ref";

type Known = Pick<Task["options"], "people" | "tags">;

// Estructura

export async function createFolder(session: Session, options: { name: string; project: string }) {
  const project = projectBy(await structureOf(session), options.project);
  const made = await session.write((api) =>
    api.folders.create.mutate({ projectId: project.projectId, name: options.name }),
  );
  return { made, project };
}

export async function createBoard(
  session: Session,
  options: { name: string; project: string; folder?: string | undefined },
) {
  const { name, folder } = options;
  const project = projectBy(await structureOf(session), options.project);
  const folderId =
    folder === undefined
      ? null
      : pick(
          project.folders,
          folder,
          "la carpeta",
          (one) => ({ id: one.folderId, name: one.name }),
          { list: true },
        ).folderId;
  const made = await session.write((api) =>
    api.boards.create.mutate({ projectId: project.projectId, folderId, name }),
  );
  return { made, project };
}

// Tareas

const tagBy = (tags: readonly { tagId: string; name: string }[], name: string) =>
  pick(tags, name, "el tag", (tag) => ({ id: tag.tagId, name: tag.name }));

/** Pone los tags que se llaman así, o los crea, como al escribirlos en la web. */
async function addTags(
  session: Session,
  taskId: string,
  visible: Known["tags"],
  names: readonly string[],
): Promise<void> {
  const tags = [...visible];
  for (const name of names) {
    // Un id que no está no es el nombre de uno nuevo.
    let tag = isId(name)
      ? tagBy(tags, name)
      : tags.find((known) => same(known.name) === same(name));
    if (tag === undefined) {
      const workspaceId = await workspaceIdOf(session);
      const { tagId } = await session.write((api) => api.tags.create.mutate({ workspaceId, name }));
      tag = { tagId, name };
      tags.push(tag);
    }
    const { tagId } = tag;
    await session.write((api) => api.tasks.addTag.mutate({ taskId, tagId }));
  }
}

/** El tablero donde crear: el que se dice o, si no hay otro, el único. */
async function boardFor(session: Session, typed: string | undefined): Promise<string> {
  if (typed !== undefined && isId(typed)) return typed.trim();
  const structure = await structureOf(session);
  if (typed !== undefined) return boardBy(boardsOf(structure), typed).boardId;
  const [only, ...others] = liveBoards(structure);
  if (only === undefined || others.length > 0) {
    throw new CliError(EXIT.usage, "Di en qué tablero, con --board.", "board_missing");
  }
  return only.boardId;
}

async function columnFor(session: Session, boardId: string, typed: string): Promise<string> {
  if (isId(typed)) return typed.trim();
  const { columns } = await session.read((api) => api.tasks.list.query({ boardId }));
  return columnBy(columns, typed, ({ id }) => id).id;
}

export interface NewTask {
  title: string;
  parent?: string | undefined;
  board?: string | undefined;
  column?: string | undefined;
  assign: readonly string[];
  tag: readonly string[];
  fields: Omit<Fields, "title">;
}

export async function createTask(opened: Session, options: NewTask) {
  const { title, fields } = options;
  let session = opened;
  let boardId: string;
  let parentId: string | undefined;
  /** Lo que se puede asignar y poner, solo si hace falta. */
  let known: Known = { people: [], tags: [] };
  if (options.parent === undefined) {
    boardId = await boardFor(session, options.board);
    if (options.assign.length + options.tag.length > 0) {
      const { people, readerIds, tags } = await session.read((api) =>
        api.tasks.filters.query({ boardId }),
      );
      known = { people: people.filter(({ userId }) => readerIds.includes(userId)), tags };
    }
  } else {
    if (options.board !== undefined) {
      throw new CliError(
        EXIT.usage,
        "Una subtarea va en el tablero de su padre: quita --board.",
        "board_with_parent",
      );
    }
    const parent = await editable(opened, options.parent);
    ({ session } = parent);
    if (parent.found.place === null) throw fromReason("forbidden");
    ({ boardId } = parent.found.place.board);
    parentId = parent.found.taskId;
    // Quien solo ve el padre también verá a su hija.
    known = parent.found.options;
  }
  // Todo lo que se nombra se busca antes de crear nada.
  const people = options.assign.map((handle) => personBy(known.people, handle).userId);
  const columnId =
    options.column === undefined ? undefined : await columnFor(session, boardId, options.column);
  const made = await session.write((api) =>
    api.tasks.create.mutate({
      title,
      boardId,
      ...fields,
      ...(columnId === undefined ? {} : { columnId }),
      ...(parentId === undefined ? {} : { parentId }),
    }),
  );
  const { taskId, key } = made;
  try {
    if (people.length > 0) {
      await session.write((api) =>
        api.tasks.setAssignees.mutate({ taskId, add: people, remove: [] }),
      );
    }
    await addTags(session, taskId, known.tags, options.tag);
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    // Ya existe: repetirlo la duplicaría.
    throw new CliError(
      error.exitCode,
      `${key} se ha creado, pero sin todo lo que pedías. ${error.message}`,
      error.reason,
    );
  }
  return { taskId, key };
}

/** Sin leerla: basta con poder escribir. */
export const updateTask = (
  session: Session,
  ref: string,
  changes: Fields,
  expected?: { descriptionMd: string },
) =>
  forTask(session, ref).write(
    (api) =>
      api.tasks.update.mutate({
        taskId: ref,
        changes,
        ...(expected === undefined ? {} : { expected }),
      }),
    noTask(ref),
  );

export async function moveTask(opened: Session, ref: string, to: string) {
  const { session, found } = await editable(opened, ref);
  const { columnId, name } = columnBy(found.options.columns, to, (column) => column.columnId);
  await session.write((api) => api.tasks.move.mutate({ taskId: found.taskId, columnId }));
  return { key: found.key, column: name };
}

export async function transferTask(
  opened: Session,
  ref: string,
  to: { board: string; column?: string | undefined },
) {
  const { session, found } = await editable(opened, ref);
  if (found.parent !== null) throw fromReason("subtask_follows_parent");
  const { projects } = await session.read((api) =>
    api.tasks.destinations.query({ taskId: found.taskId }),
  );
  const board = pick(
    projects.flatMap(({ name, boards }) => boards.map((one) => ({ ...one, project: name }))),
    to.board,
    "el tablero",
    ({ boardId, slug, name, project }) => ({
      id: boardId,
      slug,
      name,
      full: `${project}/${name}`,
    }),
    { list: true },
  );
  const chosen =
    to.column === undefined
      ? {}
      : { columnId: columnBy(board.columns, to.column, (column) => column.columnId).columnId };
  // Sin columna, la equivalente la elige el servidor: la tarea pudo moverse entre medias.
  const { columnId } = await session.write((api) =>
    api.tasks.transfer.mutate({ taskId: found.taskId, boardId: board.boardId, ...chosen }),
  );
  const column = board.columns.find((item) => item.columnId === columnId)?.name ?? "";
  return { key: found.key, board: board.name, column };
}

interface Changes {
  add: readonly string[];
  remove: readonly string[];
}

export async function assignTask(opened: Session, ref: string, { add, remove }: Changes) {
  const { session, found } = await editable(opened, ref);
  const added = add.map((handle) => personBy(found.options.people, handle));
  const removed = remove.map((handle) => personBy(found.assignees, handle));
  const { changed } = await session.write((api) =>
    api.tasks.setAssignees.mutate({
      taskId: found.taskId,
      add: added.map(({ userId }) => userId),
      remove: removed.map(({ userId }) => userId),
    }),
  );
  // Como la API: quien está en las dos listas se quita.
  const handles = new Set([...found.assignees, ...added].map(({ handle }) => handle));
  for (const { handle } of removed) handles.delete(handle);
  return { key: found.key, changed, assignees: [...handles] };
}

export async function tagTask(opened: Session, ref: string, { add, remove }: Changes) {
  const { session, found } = await editable(opened, ref);
  const { taskId } = found;
  const gone = remove.map((name) => tagBy(found.tags, name));
  await addTags(session, taskId, found.options.tags, add);
  for (const { tagId } of gone) {
    await session.write((api) => api.tasks.removeTag.mutate({ taskId, tagId }));
  }
  return { key: found.key, tags: (await getTask(session, ref)).tags.map((tag) => tag.name) };
}

export async function trashTask(session: Session, ref: string) {
  const { subtasks } = await forTask(session, ref).write(
    (api) => api.tasks.trash.mutate({ taskId: ref }),
    noTask(ref),
  );
  return { trashed: true, subtasks };
}

export async function restoreTask(session: Session, ref: string) {
  const { subtasks } = await forTask(session, ref).write(
    (api) => api.tasks.restore.mutate({ taskId: ref }),
    noTask(ref),
  );
  return { restored: true, subtasks };
}

// Checklists

const listBy = (task: Task, typed: string) =>
  pick(
    task.checklists,
    typed,
    "la checklist",
    (list) => ({ id: list.checklistId, name: list.name }),
    { list: true },
  );
/** Con dos iguales se dicen los ids: el nombre de su checklist también puede repetirse. */
const itemBy = (task: Task, typed: string) =>
  pick(
    task.checklists.flatMap(({ items }) => items),
    typed,
    "el ítem",
    (one) => ({ id: one.itemId, name: one.text }),
  );

export async function addChecklist(opened: Session, ref: string, name: string) {
  const { session, found } = await editable(opened, ref);
  const made = await session.write((api) =>
    api.checklists.create.mutate({ taskId: found.taskId, name }),
  );
  return { key: found.key, ...made };
}

export async function renameChecklist(opened: Session, ref: string, typed: string, name: string) {
  const { session, found } = await editable(opened, ref);
  const { checklistId } = listBy(found, typed);
  await session.write((api) =>
    api.checklists.rename.mutate({ taskId: found.taskId, checklistId, name }),
  );
  return { key: found.key, checklistId, name };
}

/** Borrar una con ítems no se puede deshacer. Con `all` ya se ha dicho que se borre con los que tenga;
 * si no, decide `confirm`, y solo se borra si no ha llegado ninguno que no viera. */
export async function deleteChecklist(
  opened: Session,
  ref: string,
  typed: string,
  {
    all,
    confirm,
  }: { all: boolean; confirm: (list: { name: string; items: number }) => Promise<boolean> },
) {
  const { session, found } = await editable(opened, ref);
  const { checklistId, name, items } = listBy(found, typed);
  const deleted = all || items.length === 0 || (await confirm({ name, items: items.length }));
  if (deleted) {
    const seen = all ? {} : { seenItems: items.map(({ itemId }) => itemId) };
    await session.write((api) =>
      api.checklists.delete.mutate({ taskId: found.taskId, checklistId, ...seen }),
    );
  }
  return { key: found.key, checklistId, name, deleted };
}

export async function addChecklistItem(opened: Session, ref: string, typed: string, text: string) {
  const { session, found } = await editable(opened, ref);
  const { checklistId, name } = listBy(found, typed);
  const made = await session.write((api) =>
    api.checklists.addItem.mutate({ taskId: found.taskId, checklistId, text }),
  );
  return { key: found.key, checklist: name, ...made };
}

/** Sin decir cómo debe quedar, lo contrario de como está. */
export async function toggleChecklistItem(
  opened: Session,
  ref: string,
  typed: string,
  wanted?: boolean,
) {
  const { session, found } = await editable(opened, ref);
  const { itemId, text, done: before } = itemBy(found, typed);
  const done = wanted ?? !before;
  // Se manda cómo debe quedar, no «lo contrario»: si dos lo marcan a la vez, queda marcado.
  await session.write((api) =>
    api.checklists.updateItem.mutate({ taskId: found.taskId, itemId, done }),
  );
  return { key: found.key, itemId, text, done };
}

export async function renameChecklistItem(
  opened: Session,
  ref: string,
  typed: string,
  text: string,
) {
  const { session, found } = await editable(opened, ref);
  const { itemId, done } = itemBy(found, typed);
  await session.write((api) =>
    api.checklists.updateItem.mutate({ taskId: found.taskId, itemId, text }),
  );
  return { key: found.key, itemId, text, done };
}

export async function deleteChecklistItem(opened: Session, ref: string, typed: string) {
  const { session, found } = await editable(opened, ref);
  const { itemId, text } = itemBy(found, typed);
  await session.write((api) => api.checklists.deleteItem.mutate({ taskId: found.taskId, itemId }));
  return { key: found.key, itemId, text, deleted: true };
}
