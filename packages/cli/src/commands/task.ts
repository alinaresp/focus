// `foco task`: todo lo que se hace con una tarea, por su clave (`FOC-42`) o su UUID, sin salir de la
// terminal (PRD §16). Una clave ya dice su workspace, aunque el activo sea otro (PRD §5.6).
import { type Command, Option } from "commander";
import { CliError, EXIT } from "../errors";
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
import { taskRows, trashRows } from "../listings";
import {
  assignTask,
  createTask,
  moveTask,
  restoreTask,
  tagTask,
  transferTask,
  trashTask,
  updateTask,
} from "../operations";
import { block, json, plain, table } from "../output";
import { openSession } from "../session";
import { editable, REF, type Task, taskDetail } from "../task-ref";
import { TRUNCATED } from "../board";

const collect = (value: string, before: string[]) => [...before, value];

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
          const { tasks, timeZone } = await trashRows(session);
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
        const { tasks: rows, truncated } = await taskRows(session, options);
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
      const found = await taskDetail(await openSession(io), ref);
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
        const { title, parent, board, column, assign, tag } = options;
        const { title: _, ...fields } = await fieldsFrom(io, options);
        const made = await createTask(await openSession(io), {
          title,
          parent,
          board,
          column,
          assign,
          tag,
          fields,
        });
        print(made, () => `✔ ${made.key} creada\n`);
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
    const { changed } = await updateTask(await openSession(io), ref, changes);
    print({ changed }, () => (changed ? `✔ ${plain(ref)} actualizada\n` : NOTHING));
  });

  task
    .command("move")
    .description("Mueve una tarea a otra columna de su tablero")
    .argument("<tarea>", REF)
    .requiredOption("--to <columna>", "columna de destino")
    .action(async (ref: string, options: { to: string }) => {
      const now = await moveTask(await openSession(io), ref, options.to);
      print(now, () => moved(now.key, now.column));
    });

  task
    .command("done")
    .description("Mueve una tarea a la primera columna de hechas de su tablero")
    .argument("<tarea>", REF)
    .action(async (ref: string) => {
      const { session, found } = await editable(await openSession(io), ref);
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
      const now = await transferTask(await openSession(io), ref, options);
      print(now, () => `✔ ${now.key} → ${plain(now.board)} · ${plain(now.column)}\n`);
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
        const now = await assignTask(await openSession(io), ref, {
          add: name === "assign" ? [handle] : [],
          remove: name === "assign" ? [] : [handle],
        });
        const { key, assignees } = now;
        print(now, () =>
          now.changed
            ? `✔ ${key}: ${assignees.length === 0 ? "sin asignar" : assignees.map((other) => `@${plain(other)}`).join(" ")}\n`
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
      const now = await tagTask(await openSession(io), ref, options);
      print(
        now,
        () =>
          `✔ ${now.key}: ${now.tags.length === 0 ? "sin tags" : now.tags.map(plain).join(", ")}\n`,
      );
    });

  task
    .command("trash")
    .description("Envía una tarea, con sus subtareas, a la papelera")
    .argument("<tarea>", REF)
    .action(async (ref: string) => {
      const gone = await trashTask(await openSession(io), ref);
      print(gone, () => `✔ ${plain(ref)} está en la papelera${withSubtasks(gone.subtasks)}\n`);
    });

  task
    .command("restore")
    .description("Saca una tarea de la papelera")
    .argument("<tarea>", REF)
    .action(async (ref: string) => {
      const back = await restoreTask(await openSession(io), ref);
      print(back, () => `✔ ${plain(ref)} vuelve a su tablero${withSubtasks(back.subtasks)}\n`);
    });
}

const NOTHING = "Ya estaba así.\n";
const dayIn = (instant: string, timeZone: string) =>
  Temporal.Instant.from(instant).toZonedDateTimeISO(timeZone).toPlainDate().toString();
const moved = (key: string, column: string) => `✔ ${key} → ${plain(column)}\n`;
const withSubtasks = (count: number) =>
  count === 0 ? "" : count === 1 ? " con su subtarea" : ` con sus ${count} subtareas`;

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
