// Lo que sale por pantalla. Ningún token (adv.cli.token-never-in-output) y, de los textos que escribió
// alguien, ninguna secuencia que la terminal obedezca (adv.cli.terminal-escapes).
import type { Io } from "./io";
import { withoutTokens } from "./tokens";

export const guarded = (io: Io): Io => ({
  ...io,
  out: (text) => io.out(withoutTokens(text)),
  err: (text) => io.err(withoutTokens(text)),
});

/** Texto de una línea sin controles ni marcas que cambien el sentido de la escritura. */
export const plain = (text: string): string =>
  text
    .replaceAll(/\s+/gu, " ")
    .replaceAll(/[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    .trim();

/** JSON con los mismos datos: lo que una terminal obedecería va escapado. */
export const json = (value: unknown): string =>
  `${JSON.stringify(value, null, 2).replaceAll(
    /[\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  )}\n`;

/** Columnas alineadas por lo que ocupan en pantalla. */
export function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [headers, ...rows.map((row) => row.map(plain))];
  const widths = headers.map((_, i) =>
    Math.max(...lines.map((line) => Bun.stringWidth(line[i] ?? ""))),
  );
  return lines
    .map((line) =>
      line
        .map((cell, i) => cell + " ".repeat((widths[i] ?? 0) - Bun.stringWidth(cell)))
        .join("   ")
        .trimEnd(),
    )
    .map((line) => `${line}\n`)
    .join("");
}
