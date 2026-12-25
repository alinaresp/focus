// e2e.build-without-env-file (fila 56 de fase-0): el build de los E2E abre otro `bun run`, que no hereda `--no-env-file`. Aun así el `.env` del clon no llega a `next`: Bun solo lo carga para el código
// que ejecuta él mismo, no para los scripts de package.json. Aquí `next` es un doble que dice qué recibe.
import { expect, test } from "bun:test";
import { chmod, copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILD, childEnv, planOf } from "./e2e-run";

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
    // Como lo lanza scripts/e2e.ts, con lo que haya en su entorno.
    const env = childEnv({
      PATH: `${join(work, "bin")}:${process.env["PATH"]}`,
      HOME: work,
      FOCO_TESTIGO: "del-entorno",
    });
    const run = (...command: string[]) => {
      const child = Bun.spawnSync(command, { cwd: work, env });
      return child.stdout.toString() + child.stderr.toString();
    };
    // El testigo vale: el código que ejecuta Bun sí lo lee.
    expect(run("bun", "-e", "console.log(process.env.FOCO_TESTIGO)")).toContain("del-env");
    expect(run(...BUILD)).toContain("next build testigo=[]");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("e2e.passes: repetir son pasadas enteras, y nunca dos tests a la vez", () => {
  expect(planOf([])).toEqual({ passes: 1, args: [] });
  expect(planOf(["task.e2e.ts", "--repeat-each=4", "--headed"])).toEqual({
    passes: 4,
    args: ["task.e2e.ts", "--headed"],
  });
  expect(planOf(["--repeat-each", "2", "-g", "sin verificar"])).toEqual({
    passes: 2,
    args: ["-g", "sin verificar"],
  });
  for (const wrong of ["--repeat-each=0", "--repeat-each=x", "--repeat-each"]) {
    expect(() => planOf([wrong]), wrong).toThrow("--repeat-each");
  }
  for (const many of [["--workers=2"], ["--workers", "50%"], ["-j", "2"], ["-j2"]]) {
    expect(() => planOf(many), many.join(" ")).toThrow("de uno en uno");
  }
});
