// `foco mcp`: el servidor MCP. Lo arranca el asistente, que le habla por la entrada estándar.
import type { Command } from "commander";
import type { Io } from "../io";
import { serveMcp } from "../mcp/server";

export function mcpCommand(program: Command, io: Io, version: string): void {
  program
    .command("mcp")
    .description("Servidor MCP para que un asistente de IA use Foco")
    .action(async () => {
      if (io.inTty) {
        io.err(
          "Esto lo arranca tu asistente. En Claude Code se añade con: claude mcp add foco -- foco mcp\n",
        );
      }
      await serveMcp(io, version);
    });
}
