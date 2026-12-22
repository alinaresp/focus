// ci.blocks-on-failure, del lado del workflow: .github/workflows/ci.yml corre cada comprobación de
// scripts/ci.sh en su propio job, con el historial completo, y el job de commits en los PR, también
// cuando cambia la rama base. Que la fusión lo exija es una regla de GitHub (README, F0-T22).
import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const repo = join(import.meta.dir, "..");
const workflow = Bun.YAML.parse(await Bun.file(join(repo, ".github/workflows/ci.yml")).text()) as {
  on: { pull_request: { types?: string[] } };
  jobs: Record<
    string,
    {
      if?: string;
      strategy?: { matrix: { check: string[] } };
      steps: { uses?: string; with?: Record<string, unknown>; run?: string; env?: object }[];
    }
  >;
};
const ciScript = await Bun.file(join(repo, "scripts/ci.sh")).text();

/** Las comprobaciones que anuncia el uso de ci.sh, sin `prepare` ni `commits`. */
const checks = ciScript
  .match(/uso: scripts\/ci\.sh ([a-z0-9|]+)/)![1]!
  .split("|")
  .filter((name) => name !== "prepare" && name !== "commits");

describe("ci.blocks-on-failure (workflow)", () => {
  test("un job por cada comprobación de ci.sh", () => {
    expect(checks.length).toBeGreaterThan(5);
    expect([...workflow.jobs["check"]!.strategy!.matrix.check].sort()).toEqual([...checks].sort());
    const run = workflow.jobs["check"]!.steps.map((step) => step.run ?? "");
    expect(run).toContain("scripts/ci.sh ${{ matrix.check }}");
  });

  test("ningún job se omite en un PR: un check omitido cuenta como superado", () => {
    expect(workflow.jobs["check"]!.if).toBeUndefined();
    expect(workflow.jobs["commits"]!.if).toBe("github.event_name == 'pull_request'");
  });

  test("todas con el historial completo", () => {
    for (const job of Object.values(workflow.jobs)) {
      const checkout = job.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
      expect(checkout?.with?.["fetch-depth"]).toBe(0);
    }
  });

  test("los commits del PR se validan, también al cambiar la rama base", () => {
    const commits = workflow.jobs["commits"]!;
    expect(commits.steps.map((step) => step.run)).toContain("scripts/ci.sh commits");
    expect(commits.if).toContain("pull_request");
    expect(workflow.on.pull_request.types).toEqual(
      expect.arrayContaining(["opened", "synchronize", "reopened", "edited"]),
    );
  });
});
