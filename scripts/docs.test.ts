// repo.docs-links: la documentación no enlaza a nada que no exista, y las variables de entorno que
// describe el README son las que leen los servicios (packages/core/src/env.ts), ni más ni menos.
//
// Una variable cuenta como usada si el código la lee (`env.X`, `env["X"]`), no si la nombra.
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { $ } from "bun";

const repo = join(import.meta.dir, "..");
const files = (await $`git ls-files -z -co --exclude-standard -- '*.md'`.cwd(repo).quiet().text())
  .split("\0")
  .filter((file) => file !== "" && existsSync(join(repo, file)));

/** El texto sin bloques ni trozos de código: ahí un corchete no es un enlace. */
const prose = (text: string) => text.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "");

/** Los identificadores que GitHub da a los encabezados: minúsculas, sin signos, espacios a guiones. */
function anchors(text: string): Set<string> {
  const seen = new Map<string, number>();
  const ids = new Set<string>();
  for (const [, heading] of text.replace(/^```[\s\S]*?^```/gm, "").matchAll(/^#{1,6} +(.+)$/gm)) {
    const slug = heading!
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
      .replace(/\s/g, "-");
    const times = seen.get(slug) ?? 0;
    seen.set(slug, times + 1);
    ids.add(times === 0 ? slug : `${slug}-${times}`);
  }
  return ids;
}

/** A dónde enlaza un documento: enlaces con y sin título, y los de referencia por su definición. Una
 * referencia sin definir se devuelve tal cual, entre corchetes. */
function links(text: string): string[] {
  const body = prose(text);
  const inline = [
    ...body.matchAll(/\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g),
  ];
  const definitions = new Map(
    [...body.matchAll(/^ {0,3}\[([^\]\n]+)\]:\s*(?:<([^>\n]+)>|(\S+))/gm)].map(
      ([, name, angled, plain]) => [name!.toLowerCase(), (angled ?? plain)!],
    ),
  );
  const undefinedOnes = [...body.matchAll(/\[([^\]\n]+)\]\[([^\]\n]*)\]/g)]
    .map(([, label, name]) => (name === "" ? label! : name!))
    .filter((name) => !definitions.has(name.toLowerCase()))
    .map((name) => `[${name}]`);
  return [
    ...inline.map(([, angled, plain]) => (angled ?? plain)!),
    ...definitions.values(),
    ...undefinedOnes,
  ];
}

/** Las variables que valida `env.ts`. */
async function validated(): Promise<string[]> {
  const source = await Bun.file(join(repo, "packages/core/src/env.ts")).text();
  const names = [...source.matchAll(/^\s+([A-Z][A-Z_]+): (?:fromEnv\(|emailList)/gm)];
  // FOCO_ENV se resuelve aparte (TRD D30).
  return [...new Set(names.map(([, name]) => name!)), "FOCO_ENV"];
}

/** Si el código lee la variable; nombrarla en un comentario o en un texto no es leerla. */
const reads = (code: string, name: string) =>
  new RegExp(`\\benv(?:\\.${name}\\b|\\["${name}"\\])`, "i").test(
    code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1"),
  );

describe("repo.docs-links", () => {
  test("ve los enlaces con título y los de referencia", () => {
    const sample = [
      'Uno [con título](a.md "Título"), [otro](<b c.md>) y [normal](d.md#x).',
      "Por referencia: [texto][uno], [Dos][] y [perdida][nada]. `[no][cuenta]`",
      "",
      "[uno]: e.md",
      '[dos]: f.md "Título"',
    ].join("\n");
    expect(links(sample)).toEqual(["a.md", "b c.md", "d.md#x", "e.md", "f.md", "[nada]"]);
  });

  test("leer una variable no es nombrarla", () => {
    expect(reads("const x = env.LOG_LEVEL;", "LOG_LEVEL")).toBe(true);
    expect(reads('process.env["LOG_LEVEL"]', "LOG_LEVEL")).toBe(true);
    expect(reads("// env.LOG_LEVEL\n/* env.LOG_LEVEL */", "LOG_LEVEL")).toBe(false);
    expect(reads('log("falta LOG_LEVEL"); env.LOG_LEVELS', "LOG_LEVEL")).toBe(false);
  });

  test("ningún enlace interno de los documentos está roto", async () => {
    expect(files.length).toBeGreaterThan(10);
    const broken: string[] = [];
    for (const file of files) {
      const text = await Bun.file(join(repo, file)).text();
      for (const target of links(text)) {
        if (/^[a-z]+:/.test(target)) continue;
        const [path, anchor] = target.split("#") as [string, string?];
        const to = path === "" ? join(repo, file) : join(repo, dirname(file), path);
        if (!existsSync(to)) broken.push(`${file}: ${target}`);
        else if (anchor !== undefined && to.endsWith(".md")) {
          const ids = anchors(await Bun.file(to).text());
          if (!ids.has(decodeURIComponent(anchor))) broken.push(`${file}: ${target}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  test("el README describe las variables que leen los servicios, ni más ni menos", async () => {
    const readme = await Bun.file(join(repo, "README.md")).text();
    const table = readme.slice(
      readme.indexOf("## Variables de entorno"),
      readme.indexOf("Para el CLI (en el equipo"),
    );
    const documented = [...table.matchAll(/^\| `([A-Z_]+)` \|/gm)].map(([, name]) => name!);
    expect(documented.toSorted()).toEqual((await validated()).toSorted());
  });

  test("toda variable del entorno de ejemplo y de producción la lee alguien", async () => {
    const known = await validated();
    const unread: string[] = [];
    for (const file of [".env.example", "compose.coolify.yml"]) {
      const text = await Bun.file(join(repo, file)).text();
      const names =
        file === ".env.example"
          ? [...text.matchAll(/^#? ?([A-Z][A-Z_]+)=/gm)]
          : [...text.matchAll(/^ {6}([A-Z][A-Z_0-9]+): /gm)];
      expect(names.length).toBeGreaterThan(5);
      for (const [, name] of names) {
        // SERVICE_* las lee Coolify, no Foco.
        if (!name!.startsWith("SERVICE_") && !known.includes(name!)) {
          unread.push(`${relative(repo, join(repo, file))}: ${name}`);
        }
      }
    }
    expect(unread).toEqual([]);
  });

  test("ninguna variable se valida sin que nadie la use", async () => {
    // Las de adjuntos se validan ya para que el volumen esté montado; se usan en F3 (README).
    const later = ["ATTACHMENTS_DIR", "ATTACHMENTS_QUOTA_MB"];
    const code = (
      await $`git ls-files -z -co --exclude-standard -- 'apps/*/src/*.ts' 'apps/*/src/*.tsx' 'packages/*/src/*.ts'`
        .cwd(repo)
        .quiet()
        .text()
    )
      .split("\0")
      .filter((file) => /\.tsx?$/.test(file) && !/(\.test\.tsx?|core\/src\/env\.ts)$/.test(file));
    const texts = await Promise.all(
      code
        .filter((file) => existsSync(join(repo, file)))
        .map((file) => Bun.file(join(repo, file)).text()),
    );
    const all = texts.join("\n");
    const unused = (await validated()).filter((name) => !later.includes(name) && !reads(all, name));
    expect(unused).toEqual([]);
  });
});
