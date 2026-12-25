// repo.docs-links: la documentación no enlaza a nada que no exista, y las variables de entorno que
// describe el README son las que leen los servicios (packages/core/src/env.ts), ni más ni menos.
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

describe("repo.docs-links", () => {
  test("ningún enlace interno de los documentos está roto", async () => {
    expect(files.length).toBeGreaterThan(10);
    const broken: string[] = [];
    for (const file of files) {
      const text = await Bun.file(join(repo, file)).text();
      for (const [, target] of prose(text).matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^[a-z]+:/.test(target!)) continue;
        const [path, anchor] = target!.split("#") as [string, string?];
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
    const source = await Bun.file(join(repo, "packages/core/src/env.ts")).text();
    const read = [...source.matchAll(/^\s+([A-Z][A-Z_]+): (?:fromEnv\(|emailList)/gm)];
    const names = new Set(read.map(([, name]) => name!));
    names.add("FOCO_ENV"); // se resuelve aparte (TRD D30)
    expect(documented.toSorted()).toEqual([...names].toSorted());
  });

  test("toda variable del entorno de ejemplo y de producción la lee alguien", async () => {
    const source = await Bun.file(join(repo, "packages/core/src/env.ts")).text();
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
        if (!name!.startsWith("SERVICE_") && !source.includes(name!)) {
          unread.push(`${relative(repo, join(repo, file))}: ${name}`);
        }
      }
    }
    expect(unread).toEqual([]);
  });

  test("ninguna variable se valida sin que nadie la use", async () => {
    // Las de adjuntos se validan ya para que el volumen esté montado; se usan en F3 (README).
    const later = ["ATTACHMENTS_DIR", "ATTACHMENTS_QUOTA_MB"];
    const source = await Bun.file(join(repo, "packages/core/src/env.ts")).text();
    const names = [...source.matchAll(/^\s+([A-Z][A-Z_]+): (?:fromEnv\(|emailList)/gm)];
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
    const unused = names
      .map(([, name]) => name!)
      .filter((name) => !later.includes(name) && !all.includes(name));
    expect(unused).toEqual([]);
  });
});
