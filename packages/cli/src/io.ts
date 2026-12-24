// Todo lo que el CLI toca de fuera: así los tests lo ejecutan entero sin terminal, sin red y sin el
// directorio de configuración de quien los lanza.
import { isCancel, password, text } from "@clack/prompts";
import envPaths from "env-paths";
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
  /** `null` si se cancela. */
  askSecret(message: string): Promise<string | null>;
  askText(message: string, initial: string): Promise<string | null>;
  configDir: string;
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

export const processIo = (): Io => ({
  env: process.env,
  outTty: process.stdout.isTTY === true,
  inTty: process.stdin.isTTY === true,
  interactive: process.stdin.isTTY === true && process.stderr.isTTY === true,
  out: (line) => void process.stdout.write(line),
  err: (line) => void process.stderr.write(line),
  readStdin: () => Bun.stdin.text(),
  async askSecret(message) {
    const value = await password({ message, output });
    return isCancel(value) ? null : value;
  },
  async askText(message, initialValue) {
    const value = await text({ message, initialValue, output });
    return isCancel(value) ? null : value;
  },
  configDir: envPaths("foco", { suffix: "" }).config,
  fetch: (request) => fetch(request),
});
