// Un asistente conectado a `foco mcp`: el cliente del SDK de MCP al otro lado de la entrada y la salida
// del CLI, en el mismo proceso. Guarda cada línea que sale tal cual.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { CallToolResult, JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import type { Io } from "../src/io";
import { run } from "../src/run";
import { type Reply, replyOf } from "./reply";

export async function assistant(
  io: Io,
  { name = "claude-code", title }: { name?: string; title?: string } = {},
) {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let receive: ((message: JSONRPCMessage) => void) | undefined;
  let rest = "";
  const exit = run(["mcp"], {
    ...io,
    outTty: false,
    input: () => readable,
    out: (text) => {
      const whole = (rest + text).split("\n");
      rest = whole.pop()!;
      for (const line of whole) {
        lines.push(line);
        receive?.(JSON.parse(line) as JSONRPCMessage);
      }
    },
  });
  const transport: Transport = {
    start: async () => {
      receive = (message) => transport.onmessage?.(message);
    },
    send: (message) => writer.write(encoder.encode(`${JSON.stringify(message)}\n`)),
    close: async () => transport.onclose?.(),
  };
  const client = new Client({ name, version: "1.0.0", ...(title ? { title } : {}) });
  await client.connect(transport);

  return {
    client,
    lines,
    /** Escribe en la entrada lo que sea, sin pasar por el cliente. */
    raw: (bytes: string | Uint8Array) =>
      writer.write(typeof bytes === "string" ? encoder.encode(bytes) : bytes),
    async call(tool: string, args: Record<string, unknown> = {}): Promise<Reply> {
      return replyOf((await client.callTool({ name: tool, arguments: args })) as CallToolResult);
    },
    /** Cierra la entrada, como hace el cliente al irse, y espera a que el comando acabe. */
    async leave() {
      await writer.close();
      return exit;
    },
  };
}
