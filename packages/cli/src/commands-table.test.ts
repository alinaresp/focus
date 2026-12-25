// cli.commands-table: la tabla de TRD §10 y los comandos que hay son los mismos, con sus argumentos y
// sus opciones; y los ejemplos del README, comandos que existen.
import { expect, test } from "bun:test";
import type { Command } from "commander";
import { readFileSync } from "node:fs";
import type { Io } from "./io";
import { createProgram } from "./run";

/** Fases terminadas o en curso: lo de las demás todavía no existe. */
const PHASES = new Set(["F2"]);

interface Shape {
  args: number;
  /** `--to <>` lleva valor; entre corchetes, no es obligatoria. */
  options: string[];
}

const optionShape = (name: string, value: boolean, optional: boolean) => {
  const shape = value ? `${name} <>` : name;
  return optional ? `[${shape}]` : shape;
};

/** Cuántos corchetes hay abiertos en ese punto. */
const depthAt = (text: string, at: number) =>
  [...text.slice(0, at)].reduce((n, c) => n + (c === "[" ? 1 : c === "]" ? -1 : 0), 0);

/** `task move <clave> --to <columna>` → `task move`, un argumento y la opción `--to`, con su valor. */
function shapeOf(text: string): { words: string[]; shape: Shape } {
  const options = [...text.matchAll(/(--[a-z-]+)( [^\s[\]|-][^\s\]]*)?/g)]
    .map(({ 1: name, 2: value, index }) =>
      optionShape(name!, value !== undefined, depthAt(text, index) > 0),
    )
    .toSorted();
  // Fuera lo opcional y el valor de cada opción: queda el comando y sus argumentos.
  let bare = text;
  while (/\[[^[\]]*\]/.test(bare)) bare = bare.replaceAll(/\[[^[\]]*\]/g, "");
  bare = bare.replaceAll(/--[a-z-]+(?: (?:<[^>]*>|[^\s-]\S*))?/g, "");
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
    const cuts = [...text!.matchAll(/ ?\| ?/g)].filter(({ index }) => depthAt(text!, index) === 0);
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
      // Una segunda forma del mismo comando (`list --trashed`) suma sus opciones, que en él no son
      // obligatorias.
      const first = table.get(name)?.options;
      const options =
        first === undefined
          ? shape.options
          : [...first, ...shape.options.map((o) => (o.startsWith("[") ? o : `[${o}]`))].toSorted();
      table.set(name, { ...shape, options });
    }
  }
  return table;
}

function existing(command: Command, path: string[] = []): [string, Shape][] {
  if (command.commands.length > 0) {
    return command.commands.flatMap((child) => existing(child, [...path, child.name()]));
  }
  const options = command.options
    .map(({ long, required, optional, mandatory }) =>
      optionShape(long!, required || optional, !mandatory),
    )
    .toSorted();
  return [[path.join(" "), { args: command.registeredArguments.length, options }]];
}

test("cli.commands-table: los comandos del binario son los de TRD §10", () => {
  const table = documented();
  const { program } = createProgram({} as Io, "0.0.0");
  const sorted = (entries: Iterable<[string, Shape]>) =>
    Object.fromEntries([...entries].toSorted(([a], [b]) => (a < b ? -1 : 1)));
  expect(sorted(existing(program))).toEqual(sorted(table));
});

test("cli.commands-table: los ejemplos del README se pueden escribir tal cual", () => {
  const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
  const section = /## CLI y MCP\n([\s\S]*?)\n## /.exec(readme)![1]!;
  // También la orden con la que un asistente arranca el servidor: lo que va tras `--`.
  const examples = [...section.matchAll(/^(?:claude .* -- )?foco (.+?)(?: {2,}#.*)?$/gm)].map(
    ([, text]) => text!,
  );
  expect(examples.length).toBeGreaterThan(4);
  expect(section).toMatch(/^claude mcp add \S+ -- foco /m);
  const table = new Map(existing(createProgram({} as Io, "0.0.0").program));
  for (const example of examples) {
    const { words, shape } = shapeOf(example.replaceAll(/"[^"]*"/g, "X"));
    // Un valor en minúsculas parece otra palabra del comando.
    const known = words.map((_, i) => words.slice(0, words.length - i).join(" "));
    const command = known.find((name) => table.has(name));
    expect([example, command]).toEqual([example, expect.any(String)]);
    const { args, options } = table.get(command!)!;
    expect([example, shape.args + words.length - command!.split(" ").length]).toEqual([
      example,
      args,
    ]);
    const accepted = options.map((option) => option.replaceAll(/[[\]]/g, ""));
    for (const option of shape.options) expect(accepted, example).toContain(option);
    const mandatory = options.filter((option) => !option.startsWith("["));
    for (const option of mandatory) expect(shape.options, example).toContain(option);
  }
});
