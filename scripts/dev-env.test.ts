// El .env de la raíz (README, Desarrollo local) llega a cada proceso de desarrollo: `bun run --filter`
// los lanza desde la carpeta de su paquete, donde Bun no lo busca. Sin él, el worker no arranca y la
// semilla no ve un FOCO_ENV=production escrito ahí. Se ejecutan los comandos de verdad, en un repo de
// mentira cuyos programas solo dicen qué han recibido.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const repo = join(import.meta.dir, "..");
let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "foco-dev-env-"));
  writeFileSync(join(root, ".env"), "FOCO_ENV=production\nAPP_URL=http://del-archivo\n");
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

test.each([
  ["apps/worker", "dev", "src/main.ts"],
  ["packages/core", "db:migrate", "src/db/migrate.ts"],
  ["packages/core", "db:seed", "src/db/seed-main.ts"],
])(
  "%s %s recibe el .env de la raíz, y el entorno manda sobre él",
  async (folder, script, entry) => {
    const { scripts } = JSON.parse(readFileSync(join(repo, folder, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    const cwd = join(root, folder);
    mkdirSync(dirname(join(cwd, entry)), { recursive: true });
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "x", scripts }));
    writeFileSync(
      join(cwd, entry),
      "console.log(`recibido ${process.env.FOCO_ENV} ${process.env.APP_URL} fin`);",
    );
    const child = Bun.spawn(["bun", "run", script], {
      cwd,
      env: { PATH: process.env["PATH"] ?? "", APP_URL: "http://del-entorno" },
      stdout: "pipe",
      stderr: "ignore",
    });
    // Con `--watch` el proceso no termina solo: se lee hasta que lo dice.
    let output = "";
    for await (const chunk of child.stdout) {
      output += new TextDecoder().decode(chunk);
      if (output.includes(" fin")) break;
    }
    child.kill();
    expect(output).toContain("recibido production http://del-entorno fin");
  },
);
