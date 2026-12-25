// La entrada y la salida estándar como transporte de MCP: un mensaje JSON-RPC por línea. El del SDK
// descarta lo que no entiende sin responder y se cierra si un mensaje no le cabe; este contesta con un
// error y sigue (adv.mcp.invalid-json-stdio, adv.mcp.oversized-input).
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import {
  ErrorCode,
  type JSONRPCMessage,
  JSONRPCMessageSchema,
  RequestIdSchema,
} from "@modelcontextprotocol/sdk/types.js";
import type { Io } from "../io";
import { json } from "../output";

/** El mensaje más grande que se lee. Lo que una tool admite es mucho menos: esto solo cuida la memoria. */
export const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;

const NEW_LINE = 0x0a;

export class StdioTransport implements Transport {
  onclose?: Transport["onclose"];
  onerror?: Transport["onerror"];
  onmessage?: Transport["onmessage"];
  readonly #io: Pick<Io, "input" | "out" | "err">;
  readonly #ended = Promise.withResolvers<void>();

  constructor(io: Pick<Io, "input" | "out" | "err">) {
    this.#io = io;
  }

  /** Cuando se cierra la entrada: quien la escribía se ha ido. */
  get ended(): Promise<void> {
    return this.#ended.promise;
  }

  async start(): Promise<void> {
    this.#read().then(this.#ended.resolve, this.#ended.reject);
  }

  async send(message: JSONRPCMessage): Promise<void> {
    // Lo que `guarded` quitaría va escapado: un `id` con esos caracteres vuelve tal como llegó.
    this.#io.out(json(message, 0));
  }

  async close(): Promise<void> {
    this.onclose?.();
  }

  async #read(): Promise<void> {
    let parts: Uint8Array[] = [];
    let size = 0;
    const take = (part: Uint8Array) => {
      size += part.length;
      if (size > MAX_MESSAGE_BYTES) parts = [];
      else parts.push(part);
    };
    for await (const chunk of this.#io.input()) {
      let from = 0;
      for (
        let end = chunk.indexOf(NEW_LINE);
        end !== -1;
        from = end + 1, end = chunk.indexOf(NEW_LINE, from)
      ) {
        take(chunk.subarray(from, end));
        if (size > MAX_MESSAGE_BYTES) {
          this.#refuse(ErrorCode.InvalidRequest, "El mensaje es demasiado grande.");
        } else this.#line(Buffer.concat(parts).toString("utf8"));
        parts = [];
        size = 0;
      }
      take(chunk.subarray(from));
    }
  }

  #line(line: string): void {
    if (line.trim() === "") return;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      this.#refuse(ErrorCode.ParseError, "El mensaje no es JSON.");
      return;
    }
    const message = JSONRPCMessageSchema.safeParse(value);
    if (message.success) this.onmessage?.(message.data);
    else {
      const id = RequestIdSchema.safeParse((value as { id?: unknown } | null)?.id);
      this.#refuse(ErrorCode.InvalidRequest, "El mensaje no es JSON-RPC 2.0.", id.data);
    }
  }

  #refuse(code: ErrorCode, message: string, id?: string | number): void {
    this.#io.err(`✘ ${message}\n`);
    void this.send({
      jsonrpc: "2.0",
      ...(id === undefined ? {} : { id }),
      error: { code, message },
    });
  }
}
