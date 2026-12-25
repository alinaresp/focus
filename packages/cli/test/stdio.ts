// Un asistente de verdad: el cliente del SDK de MCP, que arranca el binario `foco mcp` como lo hace
// Claude Code. Corre en Node, dentro de los E2E.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { replyOf } from "./reply";

export async function connectAssistant(binary: string, env: Record<string, string>) {
  const transport = new StdioClientTransport({
    command: binary,
    args: ["mcp"],
    env,
    stderr: "pipe",
  });
  let errors = "";
  transport.stderr?.on("data", (chunk: Buffer) => (errors += chunk.toString()));
  const client = new Client({ name: "claude-code", version: "1.0.0" });
  await client.connect(transport);
  const token = env["FOCO_TOKEN"];
  return {
    client,
    /** Lo que ha escrito por la salida de errores. */
    errors: () => errors,
    /** Lo que responde una tool que debe salir bien y sin el token, que tampoco se repite al fallar. */
    async call<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      const result = await client.callTool({ name, arguments: args }).catch((error: unknown) => ({
        failed: String(error),
      }));
      const whole = JSON.stringify(result);
      if (token !== undefined && whole.includes(token)) throw new Error(`${name}: enseña el token`);
      if ("failed" in result) throw new Error(`${name}: ${whole}`);
      const reply = replyOf(result as CallToolResult);
      if (reply.isError) throw new Error(`${name}: ${reply.text}`);
      return reply.data as T;
    },
  };
}
