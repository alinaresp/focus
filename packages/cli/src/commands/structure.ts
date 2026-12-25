// `foco project`, `foco folder` y `foco board`: dónde vive el trabajo. Los proyectos archivados no
// salen en los listados (PRD §7.1).
import type { Command } from "commander";
import { boardContent, countOf, TRUNCATED } from "../board";
import { watchBoard } from "../board-watch";
import { CliError, EXIT } from "../errors";
import { dueText } from "../fields";
import type { Io } from "../io";
import { json, plain, table } from "../output";
import {
  boardBy,
  boardsOf,
  listedProject,
  liveBoards,
  liveProjects,
  pick,
  projectBy,
  quoted,
  structureOf,
  workspaceIdOf,
} from "../refs";
import { openSession } from "../session";

export function structureCommands(program: Command, io: Io, asJson: () => boolean): void {
  const print = (value: unknown, text: () => string) => io.out(asJson() ? json(value) : text());

  const project = program.command("project").description("Proyectos del workspace activo");
  project
    .command("list")
    .description("Lista los proyectos sin archivar")
    .action(async () => {
      const structure = await structureOf(await openSession(io));
      const counted = boardsOf(structure);
      const rows = liveProjects(structure).map(({ projectId, slug, name }) => ({
        projectId,
        slug,
        name,
        boards: counted.filter((board) => board.project.projectId === projectId).length,
      }));
      print(rows, () =>
        rows.length === 0
          ? "No hay proyectos.\n"
          : table(
              ["PROYECTO", "TABLEROS"],
              rows.map(({ name, boards }) => [name, String(boards)]),
            ),
      );
    });
  project
    .command("create")
    .description("Crea un proyecto en el workspace activo")
    .argument("<nombre>", "nombre del proyecto")
    .action(async (name: string) => {
      const session = await openSession(io);
      const workspaceId = await workspaceIdOf(session);
      const made = await session.write((api) => api.projects.create.mutate({ workspaceId, name }));
      print(made, () => `✔ Proyecto ${quoted(name)} creado\n`);
    });

  const folder = program.command("folder").description("Carpetas del workspace activo");
  folder
    .command("list")
    .description("Lista las carpetas")
    .option("--project <proyecto>", "solo las de un proyecto")
    .action(async (options: { project?: string }) => {
      const structure = await structureOf(await openSession(io));
      const within =
        options.project === undefined
          ? liveProjects(structure)
          : [listedProject(structure, options.project)];
      const rows = within.flatMap(({ name: inside, folders }) =>
        folders.map(({ folderId, name, boards }) => ({
          folderId,
          name,
          project: inside,
          boards: boards.length,
        })),
      );
      print(rows, () =>
        rows.length === 0
          ? "No hay carpetas.\n"
          : table(
              ["CARPETA", "PROYECTO", "TABLEROS"],
              rows.map((row) => [row.name, row.project, String(row.boards)]),
            ),
      );
    });

  folder
    .command("create")
    .description("Crea una carpeta en un proyecto")
    .argument("<nombre>", "nombre de la carpeta")
    .requiredOption("--project <proyecto>", "proyecto en el que va")
    .action(async (name: string, options: { project: string }) => {
      const session = await openSession(io);
      const inside = projectBy(await structureOf(session), options.project);
      const made = await session.write((api) =>
        api.folders.create.mutate({ projectId: inside.projectId, name }),
      );
      print(made, () => `✔ Carpeta ${quoted(name)} creada en ${quoted(inside.name)}\n`);
    });

  const board = program.command("board").description("Tableros del workspace activo");
  board
    .command("list")
    .description("Lista los tableros")
    .option("--project <proyecto>", "solo los de un proyecto")
    .action(async (options: { project?: string }) => {
      const structure = await structureOf(await openSession(io));
      const only =
        options.project === undefined ? null : listedProject(structure, options.project).projectId;
      const rows = liveBoards(structure)
        .filter(({ project: { projectId } }) => only === null || projectId === only)
        .map(({ boardId, slug, name, folder, project: inside }) => ({
          boardId,
          slug,
          name,
          folder: folder?.name ?? null,
          project: inside.name,
        }));
      print(rows, () =>
        rows.length === 0
          ? "No hay tableros.\n"
          : table(
              ["TABLERO", "PROYECTO", "CARPETA"],
              rows.map((row) => [row.name, row.project, row.folder ?? ""]),
            ),
      );
    });
  board
    .command("create")
    .description("Crea un tablero en un proyecto, con sus columnas de partida")
    .argument("<nombre>", "nombre del tablero")
    .requiredOption("--project <proyecto>", "proyecto en el que va")
    .option("--folder <carpeta>", "carpeta de ese proyecto")
    .action(async (name: string, options: { project: string; folder?: string }) => {
      const session = await openSession(io);
      const inside = projectBy(await structureOf(session), options.project);
      const folderId =
        options.folder === undefined
          ? null
          : pick(
              inside.folders,
              options.folder,
              "la carpeta",
              (one) => ({ id: one.folderId, name: one.name }),
              { list: true },
            ).folderId;
      const made = await session.write((api) =>
        api.boards.create.mutate({ projectId: inside.projectId, folderId, name }),
      );
      print(made, () => `✔ Tablero ${quoted(name)} creado en ${quoted(inside.name)}\n`);
    });
  board
    .command("show")
    .description("Muestra un tablero por columnas")
    .argument("<tablero>", "nombre, proyecto/tablero o id")
    .action(async (typed: string) => {
      const session = await openSession(io);
      const found = boardBy(boardsOf(await structureOf(session)), typed);
      const value = await boardContent(session, found);
      const { columns } = value;
      print(value, () => {
        const parts = columns.map((column) => {
          const { name, tasks } = column;
          const rows = tasks.map((task) => [
            ` ${task.key}`,
            task.title,
            task.assignees.map((handle) => `@${handle}`).join(" "),
            dueText(task),
          ]);
          return `\n${plain(name)} (${countOf(column)})\n${rows.length === 0 ? "" : table(null, rows)}`;
        });
        return `${plain(found.project.name)} / ${plain(found.name)}\n${parts.join("")}`;
      });
      if (value.truncated && !asJson()) io.err(TRUNCATED);
    });
  board
    .command("watch")
    .description("Sigue un tablero en vivo; con q se sale")
    .argument("<tablero>", "nombre, proyecto/tablero o id")
    .action(async (typed: string) => {
      if (!io.outTty || asJson()) {
        throw new CliError(
          EXIT.usage,
          "«board watch» dibuja en una terminal. Para los datos, usa «foco board show --json».",
          "not_a_terminal",
        );
      }
      const session = await openSession(io);
      const found = boardBy(boardsOf(await structureOf(session)), typed);
      await watchBoard(io, session, found);
    });
}
