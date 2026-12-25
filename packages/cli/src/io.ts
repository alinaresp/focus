// Todo lo que el CLI toca de fuera: así los tests lo ejecutan entero sin terminal, sin red y sin el
// directorio de configuración de quien los lanza.
import { confirm, isCancel, password, text } from "@clack/prompts";
import envPaths from "env-paths";
import { type Notice, notify } from "./notify";
import { withoutTokens } from "./tokens";

export interface Io {
  env: Readonly<Record<string, string | undefined>>;
  /** La salida es una terminal: sin ella, JSON (TRD §10). */
  outTty: boolean;
  /** La entrada es un teclado: leerla sin preguntar enseñaría lo que se escribe. */
  inTty: boolean;
  /** Hay alguien a quien preguntar. */
  interactive: boolean;
  out(text: string): void;
  err(text: string): void;
  readStdin(): Promise<string>;
  /** Lo mismo según llega, para hablar con otro programa. */
  input(): AsyncIterable<Uint8Array>;
  /** `null` si se cancela. */
  askSecret(message: string): Promise<string | null>;
  askText(message: string, initial: string): Promise<string | null>;
  confirm(message: string): Promise<boolean>;
  configDir: string;
  /** Un reloj que solo mide lo que pasa, en milisegundos. */
  now(): number;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  /** Donde se dibuja lo que cambia (la cuenta atrás, el tablero en vivo) y se leen sus teclas. */
  screen: { stdout: NodeJS.WriteStream; stdin: NodeJS.ReadStream };
  bell(): void;
  /** Qué hacer con Ctrl+C en vez de morir a medias; devuelve cómo quitarlo. */
  onInterrupt(listener: () => void): () => void;
  notify(notice: Notice): Promise<void>;
  fetch(request: Request): Promise<Response>;
}

/** Las preguntas van a stderr (stdout solo lleva el resultado) y pintan lo que se escribe: un token
 * pegado donde no es tampoco se ve. */
export const masked = <T extends NodeJS.WriteStream>(stream: T): T =>
  new Proxy(stream, {
    get(target, name) {
      if (name === "write") return (text: string) => target.write(withoutTokens(String(text)));
      const value: unknown = Reflect.get(target, name, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
const output = masked(process.stderr);

/** Escribe en una salida que quien lee puede cerrar antes de tiempo (`foco task list | head`): Bun lo
 * dice al escribir o después, según cuánto quede por salir. No es un fallo del comando. */
function writer(stream: NodeJS.WriteStream, closed: () => void): (text: string) => void {
  const failed = (error: unknown) => {
    if ((error as { code?: unknown }).code !== "EPIPE") throw error;
    closed();
  };
  stream.on("error", failed);
  return (text) => {
    try {
      stream.write(text);
    } catch (error) {
      failed(error);
    }
  };
}

export const sleep: Io["sleep"] = (ms, signal) =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });

export const processIo = (): Io => ({
  env: process.env,
  outTty: process.stdout.isTTY === true,
  inTty: process.stdin.isTTY === true,
  interactive: process.stdin.isTTY === true && process.stderr.isTTY === true,
  // Sin nadie que lea el resultado no hay más que hacer, tampoco seguir una sesión en marcha.
  out: writer(process.stdout, () => process.exit(0)),
  err: writer(process.stderr, () => undefined),
  readStdin: () => Bun.stdin.text(),
  input: () => Bun.stdin.stream(),
  async askSecret(message) {
    const value = await password({ message, output });
    return isCancel(value) ? null : value;
  },
  async askText(message, initialValue) {
    const value = await text({ message, initialValue, output });
    return isCancel(value) ? null : value;
  },
  async confirm(message) {
    const value = await confirm({ message, active: "Sí", inactive: "No", output });
    return value === true;
  },
  now: () => performance.now(),
  sleep,
  screen: { stdout: process.stdout, stdin: process.stdin },
  // A la terminal, no al resultado: con la salida en un archivo, la campana suena igual.
  bell: () => {
    if (process.stderr.isTTY) process.stderr.write("\u0007");
  },
  onInterrupt: (listener) => {
    process.on("SIGINT", listener);
    return () => process.off("SIGINT", listener);
  },
  notify,
  configDir: envPaths("foco", { suffix: "" }).config,
  fetch: (request) => fetch(request),
});
