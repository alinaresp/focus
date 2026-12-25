// Lo que sale por pantalla. Ningún token (adv.cli.token-never-in-output) y, de los textos que escribió
// alguien, ninguna secuencia que la terminal obedezca (adv.cli.terminal-escapes).
import type { Io } from "./io";
import { withoutTokens } from "./tokens";

/** Lo que una terminal obedece o que cambia el sentido de la escritura; el salto de línea, no, tampoco
 * el `CR LF` de un CSV. */
const COMMANDS = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu;
const harmless = (text: string): string =>
  text.replaceAll(COMMANDS, (char, at: number) => {
    if (char === "\n" || (char === "\r" && text[at + 1] === "\n")) return char;
    return char === "\t" ? "  " : "";
  });

/** Los tokens se tapan antes de quitar los controles, que sueltos ya no se reconocen como colores que lo
 * parten, y después, por si quitarlos lo ha vuelto a unir. */
const cleaned = (text: string): string => withoutTokens(harmless(withoutTokens(text)));

/** Toda la salida del CLI pasa por aquí: aunque un comando olvide `plain`, nada llega entero. */
export const guarded = (io: Io): Io => ({
  ...io,
  out: (text) => io.out(cleaned(text)),
  err: (text) => io.err(cleaned(text)),
});

/** Texto de una línea sin controles ni marcas que cambien el sentido de la escritura. */
export const plain = (text: string): string =>
  withoutTokens(text).replaceAll(/\s+/gu, " ").replaceAll(COMMANDS, "").trim();

/** Texto de varias líneas, sangrado: ninguna puede hacerse pasar por una línea del CLI. */
export const block = (text: string, indent = "  "): string =>
  withoutTokens(text)
    .trim()
    .split(/\r\n|[\r\n\u2028\u2029]/u)
    .map((line) => `${indent}${harmless(line)}`.trimEnd())
    .join("\n");

/** Antes de escapar los controles: después, uno partido por colores ya no se reconocería. */
const tokenless = (_: string, value: unknown): unknown =>
  typeof value === "string" ? withoutTokens(value) : value;

/** JSON con los mismos datos: lo que una terminal obedecería va escapado. */
export const json = (value: unknown, indent = 2): string =>
  `${JSON.stringify(value, tokenless, indent).replaceAll(
    /[\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  )}\n`;

/** Columnas alineadas por lo que ocupan en pantalla; la sangría de una celda se conserva. */
export function table(
  headers: readonly string[] | null,
  rows: readonly (readonly string[])[],
): string {
  const cell = (text: string) => `${/^ */.exec(text)?.[0] ?? ""}${plain(text)}`;
  const lines = [...(headers === null ? [] : [headers]), ...rows.map((row) => row.map(cell))];
  const widths = (lines[0] ?? []).map((_, i) =>
    Math.max(...lines.map((line) => Bun.stringWidth(line[i] ?? ""))),
  );
  return lines
    .map((line) =>
      line
        .map((text, i) => text + " ".repeat((widths[i] ?? 0) - Bun.stringWidth(text)))
        .join("   ")
        .trimEnd(),
    )
    .map((line) => `${line}\n`)
    .join("");
}
