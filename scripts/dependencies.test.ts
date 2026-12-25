// repo.dependency-audit: la CI mira cada paquete instalado contra los avisos de seguridad, lo que se
// descarta lleva escrito su motivo, y Dependabot vigila todo lo que tiene versión: paquetes, actions e
// imágenes base, que van fijadas por digest para que un build de hoy y uno de mañana sean el mismo.
import { describe, expect, test } from "bun:test";
import { chmod, copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = join(import.meta.dir, "..");
const read = (path: string) => Bun.file(join(repo, path)).text();
const matching = (pattern: string) =>
  [...new Bun.Glob(pattern).scanSync({ cwd: repo, dot: true })]
    .filter((file) => !file.includes("node_modules"))
    .toSorted();

describe("repo.dependency-audit", () => {
  test("la comprobación `audit` mira los avisos graves y nada más se salta", async () => {
    const work = await mkdtemp(join(tmpdir(), "foco-audit-"));
    try {
      await mkdir(join(work, "scripts"));
      await copyFile(join(repo, "scripts/ci.sh"), join(work, "scripts/ci.sh"));
      await Bun.write(join(work, "bin/docker"), '#!/bin/sh\nprintf "%s\\n" "$@"\n');
      await chmod(join(work, "bin/docker"), 0o755);
      const child = Bun.spawnSync(["bash", join(work, "scripts/ci.sh"), "audit"], {
        env: { ...process.env, PATH: `${join(work, "bin")}:${process.env["PATH"]}` },
      });
      expect(child.stderr.toString()).toBe("");
      expect(child.exitCode).toBe(0);
      const args = child.stdout.toString().trim().split("\n");
      const command = args.slice(args.indexOf("bun"));
      expect(command.slice(0, 3)).toEqual(["bun", "audit", "--audit-level=high"]);
      const script = await read("scripts/ci.sh");
      for (const arg of command.slice(3)) {
        const [, id] = /^--ignore=(GHSA(?:-[0-9a-z]{4}){3})$/.exec(arg) ?? [];
        expect(id, arg).toBeDefined();
        // En su línea, por qué no nos alcanza.
        expect(script).toMatch(new RegExp(`^\\s*${id} # .{20,}$`, "m"));
      }
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  test("Dependabot vigila todo lo que tiene versión y abre sus PR contra develop", async () => {
    const config = Bun.YAML.parse(await read(".github/dependabot.yml")) as {
      version: number;
      updates: {
        "package-ecosystem": string;
        directory?: string;
        directories?: string[];
        "target-branch"?: string;
        schedule: { interval: string };
        groups?: Record<string, unknown>;
      }[];
    };
    expect(config.version).toBe(2);
    const watched = config.updates.flatMap((update) =>
      [update.directory, ...(update.directories ?? [])].flatMap((directory) =>
        directory === undefined ? [] : [`${update["package-ecosystem"]} ${directory}`],
      ),
    );
    expect(watched.toSorted()).toEqual(
      ["bun /", "docker /docker", "docker-compose /", "github-actions /"].toSorted(),
    );
    for (const update of config.updates) {
      expect(update["target-branch"]).toBe("develop");
      // Un PR por ecosistema, no uno por paquete.
      expect(Object.keys(update.groups ?? {})).toHaveLength(1);
    }
  });

  test("toda imagen base va fijada por digest, y la misma etiqueta con el mismo digest", async () => {
    const images: { file: string; image: string }[] = [];
    for (const file of matching("docker/*.Dockerfile")) {
      const text = await read(file);
      const stages = new Set<string>();
      for (const [, image, stage] of text.matchAll(/^FROM (\S+)(?: AS (\S+))?/gm)) {
        if (!stages.has(image!)) images.push({ file, image: image! });
        if (stage !== undefined) stages.add(stage);
      }
      // Dependabot solo lee las líneas FROM: de otra imagen se copia a través de una etapa.
      for (const [, from] of text.matchAll(/--from=(\S+)/g)) expect([...stages]).toContain(from!);
    }
    for (const file of [...matching("compose*.yml"), ...matching("docker/*.yml")]) {
      for (const [, image] of (await read(file)).matchAll(/^\s+image: (\S+)/gm)) {
        // Las que construye el propio repo.
        if (!image!.startsWith("foco-")) images.push({ file, image: image! });
      }
    }
    expect(images.length).toBeGreaterThan(5);
    const digests = new Map<string, string>();
    for (const { file, image } of images) {
      expect(image, file).toMatch(/^[a-z0-9./-]+:[\w.-]+@sha256:[0-9a-f]{64}$/);
      const [tag, digest] = image.split("@") as [string, string];
      expect({ file, tag, digest: digests.get(tag) ?? digest }).toEqual({ file, tag, digest });
      digests.set(tag, digest);
    }
  });
});
