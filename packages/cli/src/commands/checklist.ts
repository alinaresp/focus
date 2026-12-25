// `foco checklist`: las listas de comprobación de una tarea. Renombrar y borrar se hace en la web.
import type { Command } from "commander";
import type { Io } from "../io";
import { json, plain } from "../output";
import { pick, quoted } from "../refs";
import { editable, REF } from "../task-ref";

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

  const item = checklist.command("item").description("Ítems de una checklist");
  item
    .command("add")
    .description("Añade un ítem")
    .argument("<tarea>", REF)
    .argument("<checklist>", "su nombre o su id")
    .argument("<texto>", "lo que hay que hacer")
    .action(async (ref: string, typed: string, text: string) => {
      const { session, found } = await editable(io, ref);
      const { checklistId, name } = pick(
        found.checklists,
        typed,
        "la checklist",
        (list) => ({ id: list.checklistId, name: list.name }),
        { list: true },
      );
      const made = await session.write((api) =>
        api.checklists.addItem.mutate({ taskId: found.taskId, checklistId, text }),
      );
      print({ key: found.key, ...made }, () => `✔ ${found.key} · ${plain(name)}: ${plain(text)}\n`);
    });
  item
    .command("toggle")
    .description("Marca un ítem como hecho o, si lo estaba, como pendiente")
    .argument("<tarea>", REF)
    .argument("<ítem>", "su texto o su id")
    .action(async (ref: string, typed: string) => {
      const { session, found } = await editable(io, ref);
      const { itemId, text, done } = pick(
        found.checklists.flatMap(({ name, items }) => items.map((one) => ({ ...one, list: name }))),
        typed,
        "el ítem",
        // Con dos iguales se dicen los ids: el nombre de su checklist también puede repetirse.
        (one) => ({ id: one.itemId, name: one.text }),
      );
      // Se manda cómo debe quedar, no «lo contrario»: si dos lo marcan a la vez, queda marcado.
      await session.write((api) =>
        api.checklists.updateItem.mutate({ taskId: found.taskId, itemId, done: !done }),
      );
      print(
        { key: found.key, itemId, done: !done },
        () => `✔ ${found.key}: [${done ? " " : "x"}] ${plain(text)}\n`,
      );
    });
}
