// El CLI entero como una función: argumentos y entorno dentro, código de salida fuera (TRD §10).
import { Command, CommanderError, Help } from "commander";
import { authCommands } from "./commands/auth";
import { checklistCommands } from "./commands/checklist";
import { mcpCommand } from "./commands/mcp";
import { pomodoroCommands } from "./commands/pomodoro";
import { structureCommands } from "./commands/structure";
import { taskCommands } from "./commands/task";
import { workspaceCommands } from "./commands/workspace";
import { CliError, EXIT, fromCommander } from "./errors";
import type { Io } from "./io";
import { guarded, json } from "./output";

const TITLES: Record<string, string> = {
  "Usage:": "Uso:",
  "Arguments:": "Argumentos:",
  "Options:": "Opciones:",
  "Global Options:": "Opciones globales:",
  "Commands:": "Comandos:",
};

const translated = (usage: string) =>
  usage.replaceAll("[options]", "[opciones]").replaceAll("[command]", "[comando]");
const help = new Help();

/** Ayuda en español y errores que se lanzan en vez de salir, en este comando y en todos los suyos. */
function localize(command: Command, io: Io, asJson: () => boolean): void {
  command
    .exitOverride()
    .helpOption("-h, --help", "muestra esta ayuda")
    .configureHelp({
      showGlobalOptions: true,
      styleTitle: (title) => TITLES[title] ?? title,
      commandUsage: (cmd) => translated(help.commandUsage(cmd)),
      optionDescription: ({ description, argChoices }) =>
        argChoices === undefined ? description : `${description}: ${argChoices.join(", ")}`,
      subcommandTerm: (cmd) => translated(help.subcommandTerm(cmd)),
    })
    .configureOutput({
      writeOut: io.out,
      // La ayuda de un grupo sin comando; en JSON sale como cualquier otro error.
      writeErr: (text) => {
        if (!asJson()) io.err(text);
      },
      outputError: () => undefined,
    });
  // Un grupo sin comando enseña su ayuda como error de uso, no como resultado.
  if (command.commands.length > 0) command.helpCommand(false);
  for (const child of command.commands) localize(child, io, asJson);
}

/** Todos los comandos, sin ejecutar ninguno. */
export function createProgram(io: Io, version: string, argv: readonly string[] = []) {
  const program = new Command("foco")
    .description("Foco desde la terminal: tareas, tableros y sesiones de foco")
    .version(version, "-V, --version", "muestra la versión")
    .option("--json", "salida en JSON (por defecto fuera de una terminal)");
  // Un error de uso llega antes de saber las opciones: se mira si se escribió.
  const ending = argv.indexOf("--");
  const typed = (ending === -1 ? argv : argv.slice(0, ending)).includes("--json");
  let parsed = false;
  program.hook("preAction", () => {
    parsed = true;
  });
  const asJson = () =>
    !io.outTty || (parsed ? program.opts<{ json?: boolean }>().json === true : typed);
  authCommands(program, io, asJson);
  workspaceCommands(program, io, asJson);
  structureCommands(program, io, asJson);
  taskCommands(program, io, asJson);
  checklistCommands(program, io, asJson);
  pomodoroCommands(program, io, asJson);
  mcpCommand(program, io, version);
  localize(program, io, asJson);
  return { program, asJson };
}

export async function run(argv: readonly string[], raw: Io, version = "0.0.0"): Promise<number> {
  const io = guarded(raw);
  const { program, asJson } = createProgram(io, version, argv);
  try {
    await program.parseAsync([...argv], { from: "user" });
    return EXIT.ok;
  } catch (caught) {
    if (caught instanceof CommanderError) {
      if (caught.code === "commander.helpDisplayed" || caught.code === "commander.version") {
        return EXIT.ok;
      }
      // Un grupo sin comando ya enseñó su ayuda.
      if (caught.code === "commander.help" && !asJson()) return EXIT.usage;
    }
    const error =
      caught instanceof CliError
        ? caught
        : caught instanceof CommanderError
          ? fromCommander(caught)
          : new CliError(EXIT.unexpected, "Algo ha fallado.", "unexpected");
    const { reason, message, exitCode } = error;
    io.err(asJson() ? json({ error: { reason, message, exitCode } }) : `✘ ${message}\n`);
    return error.exitCode;
  }
}
