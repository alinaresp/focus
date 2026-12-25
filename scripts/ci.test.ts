// scripts/ci.sh en un equipo con las herramientas de GNU, como los runners de GitHub (F2-T14b). La prueba
// lenta, con Docker de verdad, es scripts/ci.test.sh; aquí Docker es un doble que apunta con qué lo llaman.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmod, copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let work: string;
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), "foco-ci-"));
  await Bun.write(join(work, "bin/docker"), '#!/bin/sh\necho "$COMPOSE_PROJECT_NAME"\n');
  await chmod(join(work, "bin/docker"), 0o755);
});
afterAll(() => rm(work, { recursive: true, force: true }));

test.each([
  ["focus", "focus-ci"],
  ["foco_dos-3", "foco_dos-3-ci"],
  ["Foco.Uno", "foco-uno-ci"],
])("el proyecto de compose de la carpeta %p es válido", async (folder, project) => {
  const scripts = join(work, folder, "scripts");
  await mkdir(scripts, { recursive: true });
  await copyFile(join(import.meta.dir, "ci.sh"), join(scripts, "ci.sh"));
  const { COMPOSE_PROJECT_NAME: _, ...env } = process.env;
  const child = Bun.spawn(["bash", join(scripts, "ci.sh"), "lint"], {
    env: { ...env, PATH: `${join(work, "bin")}:${env["PATH"]}` },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect({ out, err, code: await child.exited }).toEqual({ out: `${project}\n`, err: "", code: 0 });
});
