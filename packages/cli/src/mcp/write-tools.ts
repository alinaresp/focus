// Las tools con el scope `write`: lo mismo que cambia el CLI. Ninguna purga, archiva ni administra
// (DP-16).
import { z } from "zod";
import { CliError, EXIT, fromReason } from "../errors";
import { apiFields, PRIORITIES } from "../fields";
import {
  addChecklist,
  addChecklistItem,
  assignTask,
  createBoard,
  createFolder,
  createTask,
  deleteChecklist,
  deleteChecklistItem,
  moveTask,
  renameChecklist,
  renameChecklistItem,
  restoreTask,
  tagTask,
  toggleChecklistItem,
  transferTask,
  trashTask,
  updateTask,
} from "../operations";
import { quoted } from "../refs";
import { ref, refs, task, text, workspace } from "./inputs";
import type { AddTool } from "./server";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/);
const moment = (typed: string | null | undefined) => {
  if (typed === undefined) return undefined;
  const [date = null, time = null] = typed?.split("T") ?? [];
  return { date, time };
};
const estimate = z.number().int().min(0).max(1_000_000);
/** Hasta 20 000 caracteres de los que se ven, que pueden ocupar bastante más. */
const description = z.string().max(500_000);
const priority = z
  .enum(Object.keys(PRIORITIES) as [keyof typeof PRIORITIES, ...(keyof typeof PRIORITIES)[]])
  .optional()
  .describe("Prioridad.");

const checklist = ref("Nombre o id de la checklist.");
const item = ref("Texto o id del ítem.");
const project = ref("Nombre o id del proyecto.");

export function writeTools(add: AddTool): void {
  add({
    name: "create_task",
    effect: "change",
    description: "Crea una tarea en un tablero o, con `parent`, una subtarea. Devuelve su clave.",
    input: {
      workspace,
      title: text("Título."),
      parent: ref("Clave o id de la tarea padre, para crear una subtarea.").optional(),
      board: ref(
        "Nombre del tablero, `proyecto/tablero` si se repite, o su id. No hace falta si solo hay uno.",
      ).optional(),
      column: ref("Nombre o id de la columna. Sin ella, la primera.").optional(),
      description: description.optional().describe("Descripción en Markdown."),
      priority,
      start: day.optional().describe("Inicio: 2027-01-31 o 2027-01-31T09:00."),
      due: day.optional().describe("Vencimiento, con el mismo formato."),
      estimate_minutes: estimate.optional().describe("Estimación en minutos."),
      assign: refs("Nombres de usuario a quienes se asigna."),
      tags: refs("Tags que se ponen; los que no existan se crean."),
    },
    run: (session, args) =>
      createTask(session, {
        title: args.title,
        parent: args.parent,
        board: args.board,
        column: args.column,
        assign: args.assign,
        tag: args.tags,
        fields: apiFields({
          description: args.description,
          priority: args.priority,
          start: moment(args.start),
          due: moment(args.due),
          estimate: args.estimate_minutes,
        }),
      }),
  });
  add({
    name: "update_task",
    effect: "change",
    description: "Cambia los campos de una tarea. Los que no se dicen no se tocan; null los vacía.",
    input: {
      task,
      title: text("Título nuevo.").optional(),
      description: description
        .optional()
        .describe("Descripción nueva entera, en Markdown. Vacía, la quita."),
      expected_description: description
        .optional()
        .describe(
          "La descripción que leíste antes de reescribirla: si alguien la cambió después, no se pisa.",
        ),
      priority,
      start: day.nullish().describe("Inicio: 2027-01-31 o 2027-01-31T09:00."),
      due: day.nullish().describe("Vencimiento, con el mismo formato."),
      estimate_minutes: estimate.nullish().describe("Estimación en minutos."),
    },
    run: async (session, args) => {
      const changes = apiFields({
        title: args.title,
        description: args.description,
        priority: args.priority,
        start: moment(args.start),
        due: moment(args.due),
        estimate: args.estimate_minutes,
      });
      if (Object.keys(changes).length === 0) throw fromReason("no_changes");
      const expected = args.expected_description;
      return updateTask(
        session,
        args.task,
        changes,
        expected === undefined ? undefined : { descriptionMd: expected },
      );
    },
  });
  add({
    name: "move_task",
    effect: "change",
    description: "Mueve una tarea a otra columna de su tablero.",
    input: { task, column: ref("Nombre o id de la columna de destino.") },
    run: (session, args) => moveTask(session, args.task, args.column),
  });
  add({
    name: "transfer_task",
    effect: "change",
    description: "Lleva una tarea, con sus subtareas, a otro tablero de su workspace.",
    input: {
      task,
      board: ref("Nombre del tablero de destino, `proyecto/tablero` si se repite, o su id."),
      column: ref("Nombre o id de la columna. Sin ella, la equivalente a la suya.").optional(),
    },
    run: (session, args) => transferTask(session, args.task, args),
  });
  add({
    name: "trash_task",
    effect: "change",
    description: "Envía una tarea, con sus subtareas, a la papelera. restore_task la devuelve.",
    input: { task },
    run: (session, args) => trashTask(session, args.task),
  });
  add({
    name: "restore_task",
    effect: "change",
    description: "Saca una tarea, con sus subtareas, de la papelera.",
    input: { task },
    run: (session, args) => restoreTask(session, args.task),
  });
  add({
    name: "set_assignees",
    effect: "change",
    description: "Asigna una tarea a personas o se la quita. A quien no se nombra no le afecta.",
    input: {
      task,
      add: refs("Nombres de usuario a quienes se asigna."),
      remove: refs("Nombres de usuario a quienes se les quita."),
    },
    run: async (session, args) => {
      if (args.add.length + args.remove.length === 0) throw fromReason("no_changes");
      return assignTask(session, args.task, args);
    },
  });
  add({
    name: "set_tags",
    effect: "change",
    description: "Pone y quita tags de una tarea. Los que no se nombran siguen como están.",
    input: {
      task,
      add: refs("Tags que se ponen; los que no existan se crean."),
      remove: refs("Tags que se quitan."),
    },
    run: async (session, args) => {
      if (args.add.length + args.remove.length === 0) throw fromReason("no_changes");
      return tagTask(session, args.task, args);
    },
  });

  add({
    name: "add_checklist",
    effect: "change",
    description: "Añade una checklist vacía a una tarea.",
    input: { task, name: text("Nombre de la checklist.") },
    run: (session, args) => addChecklist(session, args.task, args.name),
  });
  add({
    name: "rename_checklist",
    effect: "change",
    description: "Cambia el nombre de una checklist.",
    input: { task, checklist, name: text("Nombre nuevo.") },
    run: (session, args) => renameChecklist(session, args.task, args.checklist, args.name),
  });
  add({
    name: "delete_checklist",
    effect: "delete",
    description: "Borra una checklist con sus ítems. No se puede deshacer.",
    input: {
      task,
      checklist,
      with_items: z.boolean().optional().describe("Confirma que se borra aunque tenga ítems."),
    },
    run: (session, args) =>
      deleteChecklist(session, args.task, args.checklist, async ({ name, items }) => {
        if (args.with_items === true) return true;
        throw new CliError(
          EXIT.usage,
          `${quoted(name)} tiene ${items === 1 ? "un ítem, que se borraría" : `${items} ítems, que se borrarían`} con ella. Si es lo que se ha pedido, repite con \`with_items\`.`,
          "confirmation_required",
        );
      }),
  });
  add({
    name: "add_checklist_item",
    effect: "change",
    description: "Añade un ítem al final de una checklist.",
    input: { task, checklist, text: text("Lo que hay que hacer.") },
    run: (session, args) => addChecklistItem(session, args.task, args.checklist, args.text),
  });
  add({
    name: "toggle_checklist_item",
    effect: "change",
    description: "Marca un ítem de una checklist como hecho o como pendiente.",
    input: {
      task,
      item,
      done: z
        .boolean()
        .optional()
        .describe("Cómo debe quedar. Sin decirlo, lo contrario de como está."),
    },
    run: (session, args) => toggleChecklistItem(session, args.task, args.item, args.done),
  });
  add({
    name: "rename_checklist_item",
    effect: "change",
    description: "Cambia el texto de un ítem.",
    input: { task, item, text: text("Texto nuevo.") },
    run: (session, args) => renameChecklistItem(session, args.task, args.item, args.text),
  });
  add({
    name: "delete_checklist_item",
    effect: "delete",
    description: "Borra un ítem de una checklist. No se puede deshacer.",
    input: { task, item },
    run: (session, args) => deleteChecklistItem(session, args.task, args.item),
  });

  add({
    name: "create_folder",
    effect: "change",
    description: "Crea una carpeta en un proyecto.",
    input: { workspace, project, name: text("Nombre de la carpeta.") },
    run: async (session, args) => (await createFolder(session, args)).made,
  });
  add({
    name: "create_board",
    effect: "change",
    description: "Crea un tablero en un proyecto, con sus columnas de partida.",
    input: {
      workspace,
      project,
      name: text("Nombre del tablero."),
      folder: ref("Nombre o id de una carpeta de ese proyecto.").optional(),
    },
    run: async (session, args) => (await createBoard(session, args)).made,
  });
}
