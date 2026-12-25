// cli.commands-table: la tabla de TRD §10 y los comandos que hay son los mismos, con sus argumentos y
// sus opciones.
import { expect, test } from "bun:test";
import type { Command } from "commander";
import { readFileSync } from "node:fs";
import type { Io } from "./io";
import { createProgram } from "./run";

/** Fases terminadas o en curso: lo de las demás todavía no existe. */
const PHASES = new Set(["F2"]);
/** En la tabla y aún por hacer. Quien lo haga lo quita de aquí. */
const PENDING = ["mcp"];

interface Shape {
  args: number;
  options: string[];
}

/** `task move <clave> --to <columna>` → `task move`, un argumento y la opción `--to`. */
function shapeOf(text: string): { words: string[]; shape: Shape } {
  const options = [...text.matchAll(/--[a-z-]+/g)].map(([name]) => name).toSorted();
  // Fuera lo opcional y el valor de cada opción: queda el comando y sus argumentos.
  let bare = text;
  while (/\[[^[\]]*\]/.test(bare)) bare = bare.replaceAll(/\[[^[\]]*\]/g, "");
  bare = bare.replaceAll(/--[a-z-]+(?: (?:<[^>]*>|\S+))?/g, "");
  const tokens = bare.split(/\s+/).filter(Boolean);
  const isWord = (token: string) => /^[a-z]+$/.test(token);
  const end = tokens.findIndex((token) => !isWord(token));
  const words = end === -1 ? tokens : tokens.slice(0, end);
  return { words, shape: { args: tokens.length - words.length, options } };
}

function documented(): Map<string, Shape> {
  const trd = readFileSync(new URL("../../../docs/TRD.md", import.meta.url), "utf8");
  const block = /## 10\. CLI y MCP[\s\S]*?```\n([\s\S]*?)```/.exec(trd)![1]!;
  const table = new Map<string, Shape>();
  for (const line of block.split("\n").filter(Boolean)) {
    const [, text, phase] = /^foco (.*?) {2,}(F\d)$/.exec(line)!;
    if (!PHASES.has(phase!)) continue;
    // `|` separa comandos solo fuera de los corchetes: dentro son valores.
    const depth = (at: number) =>
      [...text!.slice(0, at)].reduce((n, c) => n + (c === "[" ? 1 : c === "]" ? -1 : 0), 0);
    const cuts = [...text!.matchAll(/ ?\| ?/g)].filter(({ index }) => depth(index) === 0);
    const parts: string[] = [];
    let from = 0;
    for (const cut of cuts) {
      parts.push(text!.slice(from, cut.index));
      from = cut.index + cut[0].length;
    }
    parts.push(text!.slice(from));
    const [group] = parts[0]!.split(" ");
    for (const [i, part] of parts.entries()) {
      const { words, shape } = shapeOf(i === 0 ? part : `${group} ${part}`);
      const name = words.join(" ");
      // Una segunda forma del mismo comando (`list --trashed`) suma sus opciones.
      const options = [...(table.get(name)?.options ?? []), ...shape.options].toSorted();
      table.set(name, { ...shape, options });
    }
  }
  return table;
}

function existing(command: Command, path: string[] = []): [string, Shape][] {
  if (command.commands.length > 0) {
    return command.commands.flatMap((child) => existing(child, [...path, child.name()]));
  }
  const options = command.options.map(({ long }) => long!).toSorted();
  return [[path.join(" "), { args: command.registeredArguments.length, options }]];
}

test("cli.commands-table: los comandos del binario son los de TRD §10", () => {
  const table = documented();
  for (const name of PENDING) expect(table.delete(name)).toBe(true);
  const { program } = createProgram({} as Io, "0.0.0");
  const sorted = (entries: Iterable<[string, Shape]>) =>
    Object.fromEntries([...entries].toSorted(([a], [b]) => (a < b ? -1 : 1)));
  expect(sorted(existing(program))).toEqual(sorted(table));
});
