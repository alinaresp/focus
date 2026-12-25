// F2-T14, del lado del workflow: un binario por sistema operativo, probado en su propio runner, y solo
// se adjunta a la release lo que se ha analizado. Que los runners de macOS y Windows lo consigan solo
// se ve al subirlo: aquí se comprueba lo que dice el YAML.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { packageManager } from "../package.json";

interface Step {
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
  "continue-on-error"?: unknown;
}
interface Job {
  if?: string;
  needs?: string | string[];
  strategy?: { matrix: unknown };
  permissions?: Record<string, string>;
  "continue-on-error"?: unknown;
  steps: Step[];
}
interface Workflow {
  on: { pull_request?: unknown; push?: { branches?: string[] }; release?: { types?: string[] } };
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
}

const folder = join(import.meta.dir, "../.github/workflows");
const workflows = await Promise.all(
  [...new Bun.Glob("*.{yml,yaml}").scanSync(folder)].map(
    async (file) => Bun.YAML.parse(await Bun.file(join(folder, file)).text()) as Workflow,
  ),
);

const runs = (job: Job) => job.steps.map((step) => step.run ?? "").join("\n");

/** El workflow de los binarios y su job de compilar. */
function binaries() {
  const found = workflows.flatMap((workflow) =>
    Object.entries(workflow.jobs)
      .filter(([, job]) => runs(job).includes("cli:build"))
      .map(([id, job]) => ({ workflow, id, job })),
  );
  expect(found).toHaveLength(1);
  return found[0]!;
}

/** El único job que puede escribir en el repo: el que adjunta. */
function attaching() {
  const writers = workflows.flatMap((workflow) => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    return Object.values(workflow.jobs).filter((job) =>
      Object.values(job.permissions ?? {}).includes("write"),
    );
  });
  expect(writers).toHaveLength(1);
  return writers[0]!;
}

/** Las trazas de los E2E que fallan: el único artefacto que no se analiza, porque está lleno de cookies
 * de cuentas que ya no existen. */
const TRACES = "test-results/";

describe("binarios por sistema operativo", () => {
  test("se compilan en Linux, macOS y Windows, en los PR y al publicar una release", () => {
    const { workflow, job } = binaries();
    const matrix = JSON.stringify(job.strategy?.matrix);
    for (const system of ["ubuntu-", "macos-", "windows-"]) expect(matrix).toContain(system);
    expect(Object.keys(workflow.on)).toContain("pull_request");
    expect(workflow.on.release?.types).toContain("published");
    // Lo que ya está verde en develop es lo que pasa a main sin volver a fusionarse (README).
    expect(workflow.on.push?.branches).toContain("develop");
    expect(job.if).toBeUndefined();
  });

  test("cada runner prueba el binario que ha compilado, con el Bun del proyecto", () => {
    const { job } = binaries();
    const script = runs(job);
    expect(script).toContain("bun install --frozen-lockfile");
    expect(script.indexOf("cli:build")).toBeLessThan(script.indexOf("binary.test.ts"));
    expect(JSON.stringify(job)).toContain("FOCO_BIN");
    const bun = job.steps.find((step) => step.uses?.startsWith("oven-sh/setup-bun@"));
    expect([bun?.with?.["bun-version"], bun?.with?.["bun-version-file"]]).toContainEqual(
      expect.stringMatching(
        new RegExp(`^(${packageManager.split("@")[1]!.replaceAll(".", "\\.")}|package\\.json)$`),
      ),
    );
    // Un fallo cuenta como fallo.
    expect(job["continue-on-error"]).toBeUndefined();
    for (const step of job.steps) expect(step["continue-on-error"]).toBeUndefined();
  });

  test("el runner de Windows no necesita nada que no traiga", () => {
    // `unzip` no está en windows-2025; 7-Zip, sí.
    expect(runs(binaries().job)).not.toMatch(/\bunzip\b/);
    // Con los finales de línea de Windows, bash no entiende los scripts que este job ejecuta.
    const scripts = ["scripts/check-secrets.sh", "docker/dev.Dockerfile", ".gitleaks.toml"];
    const { stdout } = Bun.spawnSync(["git", "check-attr", "eol", "--", ...scripts], {
      cwd: join(import.meta.dir, ".."),
    });
    expect(stdout.toString().trim().split("\n")).toEqual(
      scripts.map((script) => `${script}: eol: lf`),
    );
  });

  test("todas las actions de todos los workflows van fijadas por sha", () => {
    const used = workflows.flatMap((workflow) =>
      Object.values(workflow.jobs).flatMap((job) => job.steps.flatMap((step) => step.uses ?? [])),
    );
    expect(used.length).toBeGreaterThan(0);
    for (const action of used) expect(action).toMatch(/@[0-9a-f]{40}$/);
  });

  test("solo se adjunta en una release, con los tres en verde y después de analizarlos", () => {
    const { id } = binaries();
    const attach = attaching();
    expect(attach.permissions).toMatchObject({ contents: "write" });
    expect(runs(attach)).not.toContain("cli:build");
    expect([attach.needs].flat()).toContain(id);
    expect(attach.if).toContain("release");
    // Con estas funciones correría aunque fallara algún sistema.
    expect(attach.if).not.toMatch(/always\(|failure\(|cancelled\(/);
    const script = runs(attach);
    expect(script).toMatch(/check-secrets\.sh[ \t]+[^ \t\n]+/);
    expect(script).toContain("gh release upload");
    expect(script.indexOf("check-secrets.sh")).toBeLessThan(script.indexOf("gh release upload"));
    // La MIT pide que su aviso acompañe a cada copia.
    expect(script).toMatch(/gh release upload .*\bLICENSE\b/);
    for (const step of attach.steps) expect(step["continue-on-error"]).toBeUndefined();
  });

  // Un artefacto de un repo público lo descarga cualquiera con sesión, haya release o no.
  test("ningún artefacto se sube sin haberlo analizado antes en el mismo job", () => {
    let uploads = 0;
    for (const job of workflows.flatMap((workflow) => Object.values(workflow.jobs))) {
      for (const [index, step] of job.steps.entries()) {
        if (!step.uses?.startsWith("actions/upload-artifact@")) continue;
        if (step.with?.["path"] === TRACES) continue;
        uploads += 1;
        const folder = String(step.with?.["path"]).split("/")[0]!;
        const scanned = job.steps
          .slice(0, index)
          .findIndex((s) =>
            new RegExp(`^\\s*bash scripts/check-secrets\\.sh ${folder}\\s*$`, "m").test(
              s.run ?? "",
            ),
          );
        expect(scanned).toBeGreaterThanOrEqual(0);
        // Ni el análisis se salta ni la subida corre si falla.
        for (const s of [job.steps[scanned]!, step]) expect(s.if).toBeUndefined();
      }
    }
    expect(uploads).toBeGreaterThan(0);
  });

  test("las trazas de los E2E salen de un job al que no llega ningún secreto", () => {
    const found = workflows.flatMap((workflow) =>
      Object.values(workflow.jobs)
        .filter((job) => job.steps.some((step) => step.with?.["path"] === TRACES))
        .map((job) => ({ workflow, job })),
    );
    expect(found).toHaveLength(1);
    const { workflow, job } = found[0]!;
    // Ni `secrets.X` ni el token de GitHub, ni en el job ni en lo que hereda del workflow.
    expect(JSON.stringify(workflow)).not.toMatch(
      /\$\{\{[^}]*\b(secrets|github\.token)\b|GITHUB_TOKEN/i,
    );
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(job.permissions).toBeUndefined();
    for (const step of job.steps) {
      if (step.uses?.startsWith("actions/checkout@")) {
        expect(step.with?.["persist-credentials"]).toBe(false);
      }
    }
  });
});
