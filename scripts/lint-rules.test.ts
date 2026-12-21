// lint.a11y-violations-fail e i18n.no-literal-text-in-components: el bunfig.toml del repo
// hace fallar `bun lint` con los fixtures de scripts/fixtures/lint/ y acepta uno limpio.
import { afterAll, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = join(import.meta.dir, "..");
const fixtures = join(repo, "scripts", "fixtures", "lint");
const sandboxes: string[] = [];

// Copia el bunfig.toml real y el fixture a una carpeta temporal, en la ruta indicada.
function lintFixture(fixture: string, target: string): { code: number; output: string } {
  const dir = mkdtempSync(join(tmpdir(), "foco-lint-"));
  sandboxes.push(dir);
  cpSync(join(repo, "bunfig.toml"), join(dir, "bunfig.toml"));
  mkdirSync(join(dir, target, ".."), { recursive: true });
  cpSync(join(fixtures, fixture), join(dir, target));
  const result = Bun.spawnSync(["bun", "lint", target], {
    cwd: dir,
    stderr: "pipe",
    stdout: "pipe",
  });
  return {
    code: result.exitCode ?? -1,
    output: result.stdout.toString() + result.stderr.toString(),
  };
}

afterAll(() => {
  for (const dir of sandboxes) rmSync(dir, { recursive: true, force: true });
});

describe("lint.a11y-violations-fail", () => {
  test("onClick en div, img sin alt y hook condicional hacen fallar bun lint", () => {
    const { code, output } = lintFixture("a11y-violations.tsx", "packages/core/src/Bad.tsx");
    expect(code).toBe(1);
    expect(output).toContain("click-events-have-key-events");
    expect(output).toContain("alt-text");
    expect(output).toContain("rules-of-hooks");
  });

  test("un componente correcto pasa", () => {
    const { code, output } = lintFixture("clean.tsx", "apps/web/components/demo/Clean.tsx");
    expect({ code, output }).toEqual({ code: 0, output: expect.any(String) });
  });
});

describe("i18n.no-literal-text-in-components", () => {
  test("texto literal en JSX de apps/web hace fallar bun lint", () => {
    const { code, output } = lintFixture(
      "literal-text.tsx",
      "apps/web/components/demo/Literal.tsx",
    );
    expect(code).toBe(1);
    expect(output).toContain("jsx-no-literals");
  });
});
