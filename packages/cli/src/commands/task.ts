// `foco task`: todo lo que se hace con una tarea, por su clave (`FOC-42`) o su UUID, sin salir de la
// terminal (PRD §16). Una clave ya dice su workspace, aunque el activo sea otro (PRD §5.6).
import { type Command, Option } from "commander";
import { CliError, EXIT, fromReason } from "../errors";
import {
  DUE_CHOICES,
  type DueChoice,
  dueText,
  type FieldOptions,
  fieldsFrom,
  priorityName,
  withFields,
} from "../fields";
import type { Io } from "../io";
import { block, json, plain, table } from "../output";
import {
  type Board,
  boardBy,
  boardsOf,
  columnBy,
  isId,
  listedBoard,
  listedProject,
  liveBoards,
  personBy,
  pick,
  same,
  structureOf,
  workspaceIdOf,
} from "../refs";
import { openSession, type Outputs, type Session } from "../session";
import { editable, getTask, noTask, REF, sessionFor, type Task } from "../task-ref";
import { TRUNCATED } from "../board";

type Known = Pick<Task["options"], "people" | "tags">;

const collect = (value: string, before: string[]) => [...before, value];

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
/** Lo que hay en la papelera del workspace y se puede leer, entero: llega por páginas. */
async function trashOf(session: Session, workspaceId: string) {
  const read = (cursor: string | null): Promise<TrashPage> =>
    session.read((api) => api.trash.list.query({ workspaceId, cursor }));
  let page = await read(null);
  const { timeZone, tasks } = page;
  while (page.next !== null) {
    page = await read(page.next);
    tasks.push(...page.tasks);
  }
  return { tasks, timeZone };
}

/** Mis tareas enteras: cada grupo llega por páginas. */
async function mine(session: Session, workspaceId: string, due: DueChoice | undefined) {
  const first = await session.read((api) =>
    api.tasks.mine.query({ workspaceId, ...(due === undefined ? {} : { group: due }) }),
  );
  const found: { task: (typeof first.groups)["today"][number]; people: typeof first.people }[] = [];
  for (const group of ["overdue", "today", "week", "later", "none"] as const) {
    let page = first;
    let seen = 0;
    for (;;) {
      const { people } = page;
      found.push(...page.groups[group].map((task) => ({ task, people })));
      seen += page.groups[group].length;
      if (!page.more[group]) break;
      const offset = seen;
      page = await session.read((api) => api.tasks.mine.query({ workspaceId, group, offset }));
    }
  }
  return found;
}

export function taskCommands(program: Command, io: Io, asJson: () => boolean): void {
  const print = (value: unknown, text: () => string) => io.out(asJson() ? json(value) : text());
  const task = program.command("task").description("Tareas: ver, crear, mover y organizar");

  task
    .command("list")
    .description("Lista tareas del workspace activo; con --mine, las tuyas sin terminar")
    .option("--mine", "solo las asignadas a ti y sin terminar")
    .addOption(
      new Option("--due <plazo>", "vencidas, de hoy o del resto de la semana").choices(DUE_CHOICES),
    )
    .option("--column <columna>", "solo las de esa columna")
    .option("--board <tablero>", "solo las de un tablero")
    .option("--project <proyecto>", "solo las de un proyecto")
    .addOption(
      new Option("--trashed", "las que están en la papelera").conflicts([
        "mine",
        "due",
        "column",
        "board",
        "project",
      ]),
    )
    .action(
      async (options: {
        trashed?: true;
        mine?: true;
        due?: DueChoice;
        column?: string;
        board?: string;
        project?: string;
      }) => {
        const session = await openSession(io);
        if (options.trashed === true) {
          const { tasks, timeZone } = await trashOf(session, await workspaceIdOf(session));
          print({ tasks, truncated: false }, () =>
            tasks.length === 0
              ? "La papelera está vacía.\n"
              : table(
                  ["CLAVE", "TÍTULO", "PROYECTO", "ENVIADA"],
                  tasks.map((one) => [
                    one.key,
                    one.title,
                    one.project ?? "",
                    dayIn(one.trashedAt, timeZone),
                  ]),
                ),
          );
          return;
        }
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

        let rows: Row[] = [];
        let truncated = false;
        if (options.mine === true) {
          const found = await mine(session, structure.workspaceId, options.due);
          const everywhere = project === undefined && chosen === undefined;
          rows = found
            .filter(
              ({ task: { boardId, columnId, columnName } }) =>
                (everywhere || within.some((board) => board.boardId === boardId)) &&
                isWanted(columnId, columnName),
            )
            .map(({ task: item, people }) =>
              rowOf(item, people, {
                column: item.columnName,
                board: live.find((board) => board.boardId === item.boardId),
              }),
            );
        } else {
          // De cuatro en cuatro: un workspace con muchos tableros no agota el cupo de golpe.
          for (let i = 0; i < within.length; i += 4) {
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
              rows.push(
                ...found.map(({ item, column }) => rowOf(item, list.people, { column, board })),
              );
            }
          }
        }
        // En JSON va con los datos: un script no lee los avisos.
        print({ tasks: rows, truncated }, () =>
          rows.length === 0
            ? "No hay tareas.\n"
            : table(
                ["CLAVE", "TÍTULO", "COLUMNA", "VENCE"],
                rows.map((row) => [row.key, row.title, row.column ?? "", dueText(row)]),
              ),
        );
        if (truncated && !asJson()) io.err(TRUNCATED);
      },
    );

  task
    .command("show")
    .description("Muestra una tarea entera")
    .argument("<tarea>", REF)
    .action(async (ref: string) => {
      const { options: _, ...found } = await getTask(await sessionFor(io, ref), ref);
      print(found, () => described(found));
    });

  withFields(
    task
      .command("create")
      .description("Crea una tarea")
      .requiredOption("--title <título>", "título")
      .option("--parent <tarea>", "la crea como subtarea de otra")
      .option("--board <tablero>", "tablero; no hace falta si solo hay uno o con --parent")
      .option("--column <columna>", "columna; por defecto, la primera"),
  )
    .option("--assign <@persona>", "a quién se asigna; se puede repetir", collect, [])
    .option("--tag <tag>", "tag, que se crea si no existe; se puede repetir", collect, [])
    .action(
      async (
        options: FieldOptions & {
          title: string;
          parent?: string;
          board?: string;
          column?: string;
          assign: string[];
          tag: string[];
        },
      ) => {
        const { title, ...fields } = {
          ...(await fieldsFrom(io, options)),
          title: options.title,
        };
        let session: Session;
        let boardId: string;
        let parentId: string | undefined;
        /** Lo que se puede asignar y poner, solo si hace falta. */
        let known: Known = { people: [], tags: [] };
        const named = options.assign.length + options.tag.length > 0;
        if (options.parent === undefined) {
          session = await openSession(io);
          boardId = await boardFor(session, options.board);
          if (named) {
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
          const parent = await editable(io, options.parent);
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
          options.column === undefined
            ? undefined
            : await columnFor(session, boardId, options.column);
        const made = await session.write((api) =>
          api.tasks.create.mutate({
            title,
            boardId,
            ...fields,
            ...(columnId === undefined ? {} : { columnId }),
            ...(parentId === undefined ? {} : { parentId }),
          }),
        );
        try {
          const { taskId } = made;
          if (people.length > 0) {
            await session.write((api) =>
              api.tasks.setAssignees.mutate({ taskId, add: people, remove: [] }),
            );
          }
          await addTags(session, taskId, known.tags, options.tag);
        } catch (error) {
          if (!(error instanceof CliError)) throw error;
          // Ya existe: repetir el comando la duplicaría.
          throw new CliError(
            error.exitCode,
            `${made.key} se ha creado, pero sin todo lo que pedías. ${error.message}`,
            error.reason,
          );
        }
        print({ taskId: made.taskId, key: made.key }, () => `✔ ${made.key} creada\n`);
      },
    );

  withFields(
    task
      .command("update")
      .description("Cambia los campos de una tarea")
      .argument("<tarea>", REF)
      .option("--title <título>", "título"),
  ).action(async (ref: string, options: FieldOptions) => {
    const changes = await fieldsFrom(io, options);
    if (Object.keys(changes).length === 0) {
      throw new CliError(EXIT.usage, "Di qué cambia: --title, --due…", "no_changes");
    }
    const session = await sessionFor(io, ref);
    const { changed } = await session.write(
      (api) => api.tasks.update.mutate({ taskId: ref, changes }),
      noTask(ref),
    );
    print({ changed }, () => (changed ? `✔ ${plain(ref)} actualizada\n` : NOTHING));
  });

  task
    .command("move")
    .description("Mueve una tarea a otra columna de su tablero")
    .argument("<tarea>", REF)
    .requiredOption("--to <columna>", "columna de destino")
    .action(async (ref: string, options: { to: string }) => {
      const { session, found } = await editable(io, ref);
      const column = columnBy(found.options.columns, options.to, ({ columnId }) => columnId);
      await session.write((api) =>
        api.tasks.move.mutate({ taskId: found.taskId, columnId: column.columnId }),
      );
      print({ key: found.key, column: column.name }, () => moved(found.key, column.name));
    });

  task
    .command("done")
    .description("Mueve una tarea a la primera columna de hechas de su tablero")
    .argument("<tarea>", REF)
    .action(async (ref: string) => {
      const { session, found } = await editable(io, ref);
      if (found.column?.category === "done") {
        print({ key: found.key, column: found.column.name }, () => NOTHING);
        return;
      }
      const column = found.options.columns.find(({ category }) => category === "done");
      if (column === undefined) {
        throw new CliError(
          EXIT.notFound,
          "Su tablero no tiene ninguna columna de hechas.",
          "no_done_column",
        );
      }
      await session.write((api) =>
        api.tasks.move.mutate({ taskId: found.taskId, columnId: column.columnId }),
      );
      print({ key: found.key, column: column.name }, () => moved(found.key, column.name));
    });

  task
    .command("transfer")
    .description("Lleva una tarea, con sus subtareas, a otro tablero del workspace")
    .argument("<tarea>", REF)
    .requiredOption("--board <tablero>", "tablero de destino")
    .option("--column <columna>", "columna; por defecto, la equivalente a la suya")
    .action(async (ref: string, options: { board: string; column?: string }) => {
      const { session, found } = await editable(io, ref);
      if (found.parent !== null) throw fromReason("subtask_follows_parent");
      const { projects } = await session.read((api) =>
        api.tasks.destinations.query({ taskId: found.taskId }),
      );
      const board = pick(
        projects.flatMap(({ name, boards }) => boards.map((to) => ({ ...to, project: name }))),
        options.board,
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
        options.column === undefined
          ? {}
          : {
              columnId: columnBy(board.columns, options.column, (column) => column.columnId)
                .columnId,
            };
      // Sin --column, la equivalente la elige el servidor: la tarea pudo moverse entre medias.
      const { columnId } = await session.write((api) =>
        api.tasks.transfer.mutate({ taskId: found.taskId, boardId: board.boardId, ...chosen }),
      );
      const column = board.columns.find((item) => item.columnId === columnId)?.name ?? "";
      print(
        { key: found.key, board: board.name, column },
        () => `✔ ${found.key} → ${plain(board.name)} · ${plain(column)}\n`,
      );
    });

  for (const [name, description] of [
    ["assign", "Asigna una tarea a alguien, además de a quien ya la tenga"],
    ["unassign", "Quita a alguien de una tarea"],
  ] as const) {
    task
      .command(name)
      .description(description)
      .argument("<tarea>", REF)
      .argument("<@persona>", "su nombre de usuario")
      .action(async (ref: string, handle: string) => {
        const { session, found } = await editable(io, ref);
        const person = personBy(name === "assign" ? found.options.people : found.assignees, handle);
        const { changed } = await session.write((api) =>
          api.tasks.setAssignees.mutate({
            taskId: found.taskId,
            add: name === "assign" ? [person.userId] : [],
            remove: name === "assign" ? [] : [person.userId],
          }),
        );
        const now = found.assignees
          .map(({ handle: other }) => other)
          .filter((other) => other !== person.handle)
          .concat(name === "assign" ? [person.handle] : []);
        print({ key: found.key, changed, assignees: now }, () =>
          changed
            ? `✔ ${found.key}: ${now.length === 0 ? "sin asignar" : now.map((other) => `@${plain(other)}`).join(" ")}\n`
            : NOTHING,
        );
      });
  }

  task
    .command("tag")
    .description("Pone y quita tags")
    .argument("<tarea>", REF)
    .option("--add <tag>", "tag que se pone, y se crea si no existe; se puede repetir", collect, [])
    .option("--remove <tag>", "tag que se quita; se puede repetir", collect, [])
    .action(async (ref: string, options: { add: string[]; remove: string[] }) => {
      if (options.add.length + options.remove.length === 0) {
        throw new CliError(EXIT.usage, "Di qué tag, con --add o --remove.", "no_changes");
      }
      const { session, found } = await editable(io, ref);
      const { taskId } = found;
      const gone = options.remove.map((name) => tagBy(found.tags, name));
      await addTags(session, taskId, found.options.tags, options.add);
      for (const { tagId } of gone) {
        await session.write((api) => api.tasks.removeTag.mutate({ taskId, tagId }));
      }
      const tags = (await getTask(session, ref)).tags.map((tag) => tag.name);
      print(
        { key: found.key, tags },
        () => `✔ ${found.key}: ${tags.length === 0 ? "sin tags" : tags.map(plain).join(", ")}\n`,
      );
    });

  task
    .command("trash")
    .description("Envía una tarea, con sus subtareas, a la papelera")
    .argument("<tarea>", REF)
    .action(async (ref: string) => {
      const session = await sessionFor(io, ref);
      const { subtasks } = await session.write(
        (api) => api.tasks.trash.mutate({ taskId: ref }),
        noTask(ref),
      );
      print(
        { trashed: true, subtasks },
        () => `✔ ${plain(ref)} está en la papelera${withSubtasks(subtasks)}\n`,
      );
    });

  task
    .command("restore")
    .description("Saca una tarea de la papelera")
    .argument("<tarea>", REF)
    .action(async (ref: string) => {
      const session = await sessionFor(io, ref);
      const { subtasks } = await session.write(
        (api) => api.tasks.restore.mutate({ taskId: ref }),
        noTask(ref),
      );
      print(
        { restored: true, subtasks },
        () => `✔ ${plain(ref)} vuelve a su tablero${withSubtasks(subtasks)}\n`,
      );
    });
}

const NOTHING = "Ya estaba así.\n";
const dayIn = (instant: string, timeZone: string) =>
  Temporal.Instant.from(instant).toZonedDateTimeISO(timeZone).toPlainDate().toString();
const moved = (key: string, column: string) => `✔ ${key} → ${plain(column)}\n`;
const withSubtasks = (count: number) =>
  count === 0 ? "" : count === 1 ? " con su subtarea" : ` con sus ${count} subtareas`;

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

function described(task: Omit<Task, "options">): string {
  const when = (date: string | null, time: string | null) =>
    date === null ? "" : `${date}${time === null ? "" : ` ${time}`}`;
  const facts: [string, string][] = [
    ["Columna", task.column?.name ?? ""],
    ["Tablero", task.place === null ? "" : `${task.place.project.name} / ${task.place.board.name}`],
    [
      "Subtarea de",
      task.parent === null || task.parent === "hidden"
        ? ""
        : `${task.parent.key} ${task.parent.title}`,
    ],
    ["Prioridad", task.priority === "none" ? "" : priorityName(task.priority)],
    ["Inicio", when(task.startDate, task.startTime)],
    ["Vence", dueText(task)],
    ["Estimación", task.estimateMinutes === null ? "" : `${task.estimateMinutes} min`],
    ["Dedicado", task.dedicatedMs === 0 ? "" : `${Math.round(task.dedicatedMs / 60_000)} min`],
    ["Asignada a", task.assignees.map(({ handle }) => `@${handle}`).join(" ")],
    ["Tags", task.tags.map(({ name }) => name).join(", ")],
  ];
  const parts = [
    `${task.key}  ${plain(task.title)}${task.trashed ? "  (en la papelera)" : ""}\n`,
    table(
      null,
      facts.filter(([, value]) => value !== ""),
    ),
  ];
  if (task.descriptionMd.trim() !== "") parts.push(`\n${block(task.descriptionMd)}\n`);
  for (const { name, items } of task.checklists) {
    const done = items.filter((item) => item.done).length;
    parts.push(
      `\n${plain(name)} (${done}/${items.length})\n`,
      ...items.map((item) => `  [${item.done ? "x" : " "}] ${plain(item.text)}\n`),
    );
  }
  if (task.subtasks.length > 0) {
    parts.push(
      `\nSubtareas\n`,
      table(
        null,
        task.subtasks.map(({ key, title, column }) => [`  ${key}`, title, column?.name ?? ""]),
      ),
    );
  }
  return parts.join("");
}
