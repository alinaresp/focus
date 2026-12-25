// Un asistente conectado a `foco mcp`: el cliente del SDK de MCP al otro lado de la entrada y la salida
// del CLI, en el mismo proceso. Guarda cada línea que sale tal cual.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { CallToolResult, JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import type { Io } from "../src/io";
import { run } from "../src/run";

export interface Reply {
  /** Lo que lee el asistente, entero. */
  text: string;
  isError: boolean;
  /** Lo que va entre las marcas, como dato. */
  data: unknown;
}

export const OPEN = "<datos_de_foco>";
export const CLOSE = "</datos_de_foco>";

/** Lo que va entre las marcas; falla si hay más de un par o algo después. */
export function inside(text: string): unknown {
  const [before, rest, ...more] = text.split(OPEN);
  const [data, after, ...others] = (rest ?? "").split(CLOSE);
  if (more.length + others.length > 0 || after?.trim() !== "" || before === undefined) {
    throw new Error(`mal delimitado: ${text}`);
  }
  return JSON.parse(data!);
}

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
      const result = (await client.callTool({ name: tool, arguments: args })) as CallToolResult;
      // Todo va en un solo bloque de texto: nada llega sin sus marcas por otro lado.
      const [block, ...others] = result.content;
      if (block?.type !== "text" || others.length > 0 || "structuredContent" in result) {
        throw new Error(`respuesta inesperada: ${JSON.stringify(result)}`);
      }
      const { text } = block;
      return {
        text,
        isError: result.isError === true,
        data: text.includes(OPEN) ? inside(text) : undefined,
      };
    },
    /** Cierra la entrada, como hace el cliente al irse, y espera a que el comando acabe. */
    async leave() {
      await writer.close();
      return exit;
    },
  };
}
