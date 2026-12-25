// `foco checklist`: las listas de comprobación de una tarea.
import type { Command } from "commander";
import { CliError, EXIT } from "../errors";
import type { Io } from "../io";
import {
  addChecklist,
  addChecklistItem,
  deleteChecklist,
  deleteChecklistItem,
  renameChecklist,
  renameChecklistItem,
  toggleChecklistItem,
} from "../operations";
import { json, plain } from "../output";
import { quoted } from "../refs";
import { openSession } from "../session";
import { REF } from "../task-ref";

const LIST = "su nombre o su id";
const ITEM = "su texto o su id";

export function checklistCommands(program: Command, io: Io, asJson: () => boolean): void {
  const print = (value: unknown, text: () => string) => io.out(asJson() ? json(value) : text());
  const checklist = program.command("checklist").description("Checklists de una tarea");

  checklist
    .command("add")
    .description("Añade una checklist a una tarea")
    .argument("<tarea>", REF)
    .argument("<título>", "nombre de la checklist")
    .action(async (ref: string, name: string) => {
      const made = await addChecklist(await openSession(io), ref, name);
      print(made, () => `✔ ${made.key}: checklist ${quoted(name)}\n`);
    });

  checklist
    .command("rename")
    .description("Cambia el nombre de una checklist")
    .argument("<tarea>", REF)
    .argument("<checklist>", LIST)
    .argument("<título>", "el nombre nuevo")
    .action(async (ref: string, typed: string, name: string) => {
      const now = await renameChecklist(await openSession(io), ref, typed, name);
      print(now, () => `✔ ${now.key}: checklist ${quoted(name)}\n`);
    });
  checklist
    .command("delete")
    .description("Borra una checklist con sus ítems; no se puede deshacer")
    .argument("<tarea>", REF)
    .argument("<checklist>", LIST)
    .option("--yes", "sin preguntar, aunque tenga ítems")
    .action(async (ref: string, typed: string, options: { yes?: boolean }) => {
      const confirm = async (list: { name: string; items: number }) => {
        const what = `${quoted(list.name)}, con ${list.items === 1 ? "su ítem" : `sus ${list.items} ítems`}`;
        if (io.interactive) return io.confirm(`¿Borrar ${what}?`);
        throw new CliError(
          EXIT.usage,
          `Se borraría ${what}. Repite con --yes si es lo que quieres.`,
          "confirmation_required",
        );
      };
      const how = { all: options.yes === true, confirm };
      const gone = await deleteChecklist(await openSession(io), ref, typed, how);
      print(gone, () =>
        gone.deleted
          ? `✔ ${gone.key}: checklist ${quoted(gone.name)} borrada\n`
          : "No se ha borrado nada.\n",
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
      const made = await addChecklistItem(await openSession(io), ref, typed, text);
      print(made, () => `✔ ${made.key} · ${plain(made.checklist)}: ${plain(text)}\n`);
    });
  item
    .command("toggle")
    .description("Marca un ítem como hecho o, si lo estaba, como pendiente")
    .argument("<tarea>", REF)
    .argument("<ítem>", ITEM)
    .action(async (ref: string, typed: string) => {
      print(...lineOf(await toggleChecklistItem(await openSession(io), ref, typed)));
    });
  item
    .command("rename")
    .description("Cambia el texto de un ítem")
    .argument("<tarea>", REF)
    .argument("<ítem>", ITEM)
    .argument("<texto>", "el texto nuevo")
    .action(async (ref: string, typed: string, text: string) => {
      print(...lineOf(await renameChecklistItem(await openSession(io), ref, typed, text)));
    });
  item
    .command("delete")
    .description("Borra un ítem; no se puede deshacer")
    .argument("<tarea>", REF)
    .argument("<ítem>", ITEM)
    .action(async (ref: string, typed: string) => {
      const gone = await deleteChecklistItem(await openSession(io), ref, typed);
      print(gone, () => `✔ ${gone.key}: ítem ${quoted(gone.text)} borrado\n`);
    });
}

/** Un ítem tal como ha quedado, para `print`. */
const lineOf = (item: { key: string; text: string; done: boolean }) =>
  [item, () => `✔ ${item.key}: [${item.done ? "x" : " "}] ${plain(item.text)}\n`] as const;
