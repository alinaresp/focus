// Las tools con el scope `read`: lo mismo que enseña el CLI con `--json`.
import { z } from "zod";
import { boardContent, fitTasks } from "../board";
import { CliError, EXIT } from "../errors";
import { DUE_CHOICES } from "../fields";
import {
  boardRows,
  folderRows,
  projectRows,
  taskRows,
  trashRows,
  workspaceRows,
} from "../listings";
import { boardBy, boardsOf, structureOf } from "../refs";
import { taskDetail } from "../task-ref";
import { ref, task, workspace } from "./inputs";
import type { AddTool } from "./server";

const project = ref("Nombre o id de un proyecto.").optional();
const limit = z
  .number()
  .int()
  .min(1)
  .max(1_000)
  .default(100)
  .describe("Cuántas tareas devolver como mucho.");

export function readTools(add: AddTool): void {
  add({
    name: "list_workspaces",
    effect: "read",
    description: "Lista los workspaces de la cuenta, con su clave, tu rol y cuál es el activo.",
    input: {},
    run: (session) => workspaceRows(session),
  });
  add({
    name: "list_projects",
    effect: "read",
    description: "Lista los proyectos sin archivar de un workspace.",
    input: { workspace },
    run: async (session) => projectRows(await structureOf(session)),
  });
  add({
    name: "list_folders",
    effect: "read",
    description: "Lista las carpetas de un workspace o de un proyecto.",
    input: { workspace, project },
    run: async (session, args) => folderRows(await structureOf(session), args.project),
  });
  add({
    name: "list_boards",
    effect: "read",
    description: "Lista los tableros de un workspace o de un proyecto.",
    input: { workspace, project },
    run: async (session, args) => boardRows(await structureOf(session), args.project),
  });
  add({
    name: "get_board",
    effect: "read",
    description:
      "Muestra un tablero: sus columnas, en orden, con sus tareas. `hidden` son las tareas de una columna que no caben.",
    input: {
      workspace,
      board: ref("Nombre del tablero, `proyecto/tablero` si se repite, o su id."),
      limit,
    },
    run: async (session, args) => {
      const found = boardBy(boardsOf(await structureOf(session)), args.board);
      const board = await boardContent(session, found);
      const columns = fitTasks(board.columns, args.limit);
      return { ...board, columns, truncated: columns.some(({ hidden }) => hidden > 0) };
    },
  });
  add({
    name: "list_tasks",
    effect: "read",
    description:
      "Lista tareas de un workspace, con los filtros que se den. Si `truncated`, hay más: usa otro filtro o sube `limit`. `total` es cuántas cumplen los filtros, o null si no se sabe.",
    input: {
      workspace,
      mine: z.boolean().optional().describe("Solo las asignadas a ti y sin terminar."),
      due: z
        .enum(DUE_CHOICES)
        .optional()
        .describe("Vencidas (overdue), de hoy (today) o del resto de la semana (week)."),
      project,
      board: ref("Nombre o id de un tablero.").optional(),
      column: ref("Nombre o id de una columna.").optional(),
      trashed: z
        .boolean()
        .optional()
        .describe("Las que están en la papelera. No se combina con los demás filtros."),
      limit,
    },
    run: async (session, { limit: most, workspace: _, trashed, ...filters }) => {
      if (trashed === true && Object.values(filters).some((filter) => filter !== undefined)) {
        throw new CliError(EXIT.usage, "`trashed` no se combina con otros filtros.", "usage");
      }
      const { tasks, truncated } =
        trashed === true
          ? { ...(await trashRows(session)), truncated: false }
          : await taskRows(session, filters, most);
      return {
        tasks: tasks.slice(0, most),
        total: truncated ? null : tasks.length,
        truncated: truncated || tasks.length > most,
      };
    },
  });
  add({
    name: "get_task",
    effect: "read",
    description:
      "Muestra una tarea entera: descripción, fechas, personas, tags, checklists y subtareas.",
    input: { task },
    run: (session, args) => taskDetail(session, args.task),
  });
}
