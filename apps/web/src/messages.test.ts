// web.messages-used (F2-T14l): todo texto del catálogo sale en alguna pantalla. Un texto se da por
// usado si el resto de su clave aparece escrito, entero o como plantilla (`scope.${scope}`), en un
// archivo que pide su espacio de nombres o en uno que ese importa (las tablas de motivos). Lo que se
// pasa a un traductor de otro espacio no cuenta. Que toda clave usada exista lo dicen los tipos.
import { expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import messages from "../messages/es.json";

const root = import.meta.dir;
const names = [...new Glob("**/*.{ts,tsx}").scanSync(root)].filter(
  (file) => !file.includes(".test."),
);
const sources = new Map(
  await Promise.all(
    names.map(async (name) => [name, await Bun.file(join(root, name)).text()] as const),
  ),
);

function* leaves(node: object, path: readonly string[] = []): Generator<string[]> {
  for (const [name, value] of Object.entries(node)) {
    if (typeof value === "string") yield [...path, name];
    else yield* leaves(value as object, [...path, name]);
  }
}

/** Los archivos propios que importa. */
function importsOf(name: string): string[] {
  return [...sources.get(name)!.matchAll(/from "(\.[^"]+)"/g)].flatMap((match) => {
    const target = join(dirname(name), match[1]!);
    return [`${target}.ts`, `${target}.tsx`].filter((file) => sources.has(file));
  });
}

type Matcher = (key: string) => boolean;
/** Lo que está escrito en un texto: claves enteras y plantillas. */
function written(code: string): Matcher {
  const literals = new Set([...code.matchAll(/"([\w.]+)"/g)].map((match) => match[1]!));
  const templates = [...code.matchAll(/`((?:[\w.]|\$\{[^`{}]+\})*)`/g)]
    .map((match) => match[1]!)
    .filter((text) => /\w/.test(text.replace(/\$\{[^}]+\}/g, "")))
    .map((text) => new RegExp(`^${text.replaceAll(".", "\\.").replace(/\$\{[^}]+\}/g, "\\w+")}$`));
  return (key) => literals.has(key) || templates.some((template) => template.test(key));
}

/** El código sin lo que se pide a los traductores de otro espacio. Dos funciones pueden llamar igual a
 * los suyos: cada llamada es del último que se declaró antes con ese nombre. */
function without(code: string, space: string): string {
  const translators = [
    ...code.matchAll(/const (\w+) = (?:await )?(?:use|get)Translations\(\s*"([^"]+)"/g),
  ].map((match) => ({ at: match.index, variable: match[1], space: match[2] }));
  return code.replaceAll(
    /\b(\w+)(?:\.rich)?\(\s*(?:"[^"]*"|`[^`]*`)/g,
    (call, variable: string, at: number) => {
      const own = translators.findLast((one) => one.variable === variable && one.at < at);
      return own === undefined || own.space === space ? call : "";
    },
  );
}

/** Por espacio de nombres, lo que se le puede estar pidiendo en cada archivo que lo usa. */
const asked = new Map<string, Matcher[]>();
for (const [name, code] of sources) {
  const spaces = [...code.matchAll(/(?:use|get)Translations\(\s*"([^"]+)"/g)].map((one) => one[1]!);
  const helpers = importsOf(name).map((file) => written(sources.get(file)!));
  for (const space of new Set(spaces)) {
    const own = written(without(code, space));
    asked.set(space, [...(asked.get(space) ?? []), own, ...helpers]);
  }
}

/** Textos que se leen sin traductor: `messages.pageError` en la página de último recurso. */
const direct = [...sources.values()].flatMap((code) =>
  [...code.matchAll(/const \{([^}]+)\} = messages\.(\w+)/g)].flatMap((match) =>
    match[1]!.split(",").map((name) => `${match[2]}.${name.trim()}`),
  ),
);

function used(path: readonly string[]): boolean {
  if (direct.includes(path.join("."))) return true;
  return path.some((_, i) => {
    const rest = path.slice(i).join(".");
    return i > 0 && (asked.get(path.slice(0, i).join(".")) ?? []).some((has) => has(rest));
  });
}

test("web.messages-used: no queda ningún texto que nadie muestre", () => {
  const all = [...leaves(messages)];
  expect(all.length).toBeGreaterThan(500);
  expect(all.filter((path) => !used(path)).map((path) => path.join("."))).toEqual([]);
});
