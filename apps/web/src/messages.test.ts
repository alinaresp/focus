// web.messages-used (F2-T14l): todo texto del catálogo sale en alguna pantalla. Un texto se da por
// usado si su espacio de nombres se pide en algún sitio y el resto de su clave aparece escrito en el
// código, entero o como plantilla (`scope.${scope}`). Que toda clave usada exista lo dicen los tipos.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";
import messages from "../messages/es.json";

const root = import.meta.dir;
const files = [...new Glob("**/*.{ts,tsx}").scanSync(root)].filter(
  (file) => !file.includes(".test."),
);
const code = (await Promise.all(files.map((file) => Bun.file(join(root, file)).text()))).join("\n");

function* leaves(node: object, path: readonly string[] = []): Generator<string[]> {
  for (const [name, value] of Object.entries(node)) {
    if (typeof value === "string") yield [...path, name];
    else yield* leaves(value as object, [...path, name]);
  }
}

const namespaces = new Set(
  [...code.matchAll(/(?:use|get)Translations\(\s*"([^"]+)"/g)].map((match) => match[1]!),
);
const literals = new Set([...code.matchAll(/"([\w.]+)"/g)].map((match) => match[1]!));
const templates = [...code.matchAll(/`((?:[\w.]|\$\{[^`{}]+\})*)`/g)]
  .map((match) => match[1]!)
  .filter((text) => /\w/.test(text.replace(/\$\{[^}]+\}/g, "")))
  .map((text) => new RegExp(`^${text.replaceAll(".", "\\.").replace(/\$\{[^}]+\}/g, "\\w+")}$`));

/** Textos que se leen sin traductor: `messages.pageError` en la página de último recurso. */
const direct = [...code.matchAll(/const \{([^}]+)\} = messages\.(\w+)/g)].flatMap((match) =>
  match[1]!.split(",").map((name) => `${match[2]}.${name.trim()}`),
);

function used(path: readonly string[]): boolean {
  if (direct.includes(path.join("."))) return true;
  return path.some((_, i) => {
    if (i === 0 || !namespaces.has(path.slice(0, i).join("."))) return false;
    const rest = path.slice(i).join(".");
    return literals.has(rest) || templates.some((template) => template.test(rest));
  });
}

test("web.messages-used: no queda ningún texto que nadie muestre", () => {
  const all = [...leaves(messages)];
  expect(all.length).toBeGreaterThan(500);
  expect(all.filter((path) => !used(path)).map((path) => path.join("."))).toEqual([]);
});
