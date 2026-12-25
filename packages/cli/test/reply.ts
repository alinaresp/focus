// Lo que responde una tool de `foco mcp`, como lo lee un asistente.
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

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

/** Todo va en un solo bloque de texto: nada llega sin sus marcas por otro lado. */
export function replyOf(result: CallToolResult): Reply {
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
}
