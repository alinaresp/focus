// `foco checklist`: las listas de comprobación de una tarea.
import type { Command } from "commander";
import { CliError, EXIT } from "../errors";
import type { Io } from "../io";
import { json, plain } from "../output";
import { pick, quoted } from "../refs";
import { editable, REF, type Task } from "../task-ref";

const LIST = "su nombre o su id";
const ITEM = "su texto o su id";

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

export function checklistCommands(program: Command, io: Io, asJson: () => boolean): void {
  const print = (value: unknown, text: () => string) => io.out(asJson() ? json(value) : text());
  const checklist = program.command("checklist").description("Checklists de una tarea");

  checklist
    .command("add")
    .description("Añade una checklist a una tarea")
    .argument("<tarea>", REF)
    .argument("<título>", "nombre de la checklist")
    .action(async (ref: string, name: string) => {
      const { session, found } = await editable(io, ref);
      const made = await session.write((api) =>
        api.checklists.create.mutate({ taskId: found.taskId, name }),
      );
      print({ key: found.key, ...made }, () => `✔ ${found.key}: checklist ${quoted(name)}\n`);
    });

  checklist
    .command("rename")
    .description("Cambia el nombre de una checklist")
    .argument("<tarea>", REF)
    .argument("<checklist>", LIST)
    .argument("<título>", "el nombre nuevo")
    .action(async (ref: string, typed: string, name: string) => {
      const { session, found } = await editable(io, ref);
      const { checklistId } = listBy(found, typed);
      await session.write((api) =>
        api.checklists.rename.mutate({ taskId: found.taskId, checklistId, name }),
      );
      print(
        { key: found.key, checklistId, name },
        () => `✔ ${found.key}: checklist ${quoted(name)}\n`,
      );
    });
  checklist
    .command("delete")
    .description("Borra una checklist con sus ítems; no se puede deshacer")
    .argument("<tarea>", REF)
    .argument("<checklist>", LIST)
    .option("--yes", "sin preguntar, aunque tenga ítems")
    .action(async (ref: string, typed: string, options: { yes?: boolean }) => {
      const { session, found } = await editable(io, ref);
      const { checklistId, name, items } = listBy(found, typed);
      const what = `${quoted(name)}, con ${items.length === 1 ? "su ítem" : `sus ${items.length} ítems`}`;
      if (items.length > 0 && options.yes !== true) {
        if (!io.interactive) {
          throw new CliError(
            EXIT.usage,
            `Se borraría ${what}. Repite con --yes si es lo que quieres.`,
            "confirmation_required",
          );
        }
        if (!(await io.confirm(`¿Borrar ${what}?`))) {
          print({ key: found.key, checklistId, deleted: false }, () => "No se ha borrado nada.\n");
          return;
        }
      }
      await session.write((api) =>
        api.checklists.delete.mutate({ taskId: found.taskId, checklistId }),
      );
      print(
        { key: found.key, checklistId, deleted: true },
        () => `✔ ${found.key}: checklist ${quoted(name)} borrada\n`,
      );
    });

  const item = checklist.command("item").description("Ítems de una checklist");
  item
    .command("add")
    .description("Añade un ítem")
    .argument("<tarea>", REF)
    .argument("<checklist>", LIST)
    .argument("<texto>", "lo que hay que hacer")
    .action(async (ref: string, typed: string, text: string) => {
      const { session, found } = await editable(io, ref);
      const { checklistId, name } = listBy(found, typed);
      const made = await session.write((api) =>
        api.checklists.addItem.mutate({ taskId: found.taskId, checklistId, text }),
      );
      print({ key: found.key, ...made }, () => `✔ ${found.key} · ${plain(name)}: ${plain(text)}\n`);
    });
  item
    .command("toggle")
    .description("Marca un ítem como hecho o, si lo estaba, como pendiente")
    .argument("<tarea>", REF)
    .argument("<ítem>", ITEM)
    .action(async (ref: string, typed: string) => {
      const { session, found } = await editable(io, ref);
      const { itemId, text, done } = itemBy(found, typed);
      // Se manda cómo debe quedar, no «lo contrario»: si dos lo marcan a la vez, queda marcado.
      await session.write((api) =>
        api.checklists.updateItem.mutate({ taskId: found.taskId, itemId, done: !done }),
      );
      print(
        { key: found.key, itemId, done: !done },
        () => `✔ ${found.key}: [${done ? " " : "x"}] ${plain(text)}\n`,
      );
    });
  item
    .command("rename")
    .description("Cambia el texto de un ítem")
    .argument("<tarea>", REF)
    .argument("<ítem>", ITEM)
    .argument("<texto>", "el texto nuevo")
    .action(async (ref: string, typed: string, text: string) => {
      const { session, found } = await editable(io, ref);
      const { itemId, done } = itemBy(found, typed);
      await session.write((api) =>
        api.checklists.updateItem.mutate({ taskId: found.taskId, itemId, text }),
      );
      print(
        { key: found.key, itemId, text },
        () => `✔ ${found.key}: [${done ? "x" : " "}] ${plain(text)}\n`,
      );
    });
  item
    .command("delete")
    .description("Borra un ítem; no se puede deshacer")
    .argument("<tarea>", REF)
    .argument("<ítem>", ITEM)
    .action(async (ref: string, typed: string) => {
      const { session, found } = await editable(io, ref);
      const { itemId, text } = itemBy(found, typed);
      await session.write((api) =>
        api.checklists.deleteItem.mutate({ taskId: found.taskId, itemId }),
      );
      print(
        { key: found.key, itemId, deleted: true },
        () => `✔ ${found.key}: ítem ${quoted(text)} borrado\n`,
      );
    });
}
