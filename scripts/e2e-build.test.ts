// Fila 56 de fase-0: el build de los E2E (`bun run build`, scripts/e2e.ts) abre otro `bun run`, que no
// hereda `--no-env-file`. Aun así el `.env` del clon no llega a `next`: Bun solo lo carga para el código
// que ejecuta él mismo, no para los scripts de package.json. Aquí `next` es un doble que dice qué recibe.
import { expect, test } from "bun:test";
import { chmod, copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("e2e.build-without-env-file: el build no ve el .env del clon", async () => {
  const repo = join(import.meta.dir, "..");
  const work = await mkdtemp(join(tmpdir(), "foco-build-"));
  try {
    await Bun.write(join(work, "bin/next"), '#!/bin/sh\necho "next $* testigo=[$FOCO_TESTIGO]"\n');
    await chmod(join(work, "bin/next"), 0o755);
    for (const file of ["package.json", "apps/web/package.json"]) {
      await Bun.write(join(work, file), "");
      await copyFile(join(repo, file), join(work, file));
    }
    await Bun.write(join(work, ".env"), "FOCO_TESTIGO=del-env\n");
    const run = (...command: string[]) => {
      const child = Bun.spawnSync(command, {
        cwd: work,
        env: { PATH: `${join(work, "bin")}:${process.env["PATH"]}`, HOME: work },
      });
      return child.stdout.toString() + child.stderr.toString();
    };
    // El testigo vale: el código que ejecuta Bun sí lo lee.
    expect(run("bun", "-e", "console.log(process.env.FOCO_TESTIGO)")).toContain("del-env");
    expect(run("bun", "run", "build")).toContain("next build testigo=[]");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
