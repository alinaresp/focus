// El binario `foco` compilado (TRD D3): el que diga FOCO_BIN o, sin él, uno recién hecho con
// `bun run cli:build`, que es también lo que corre cada runner de la CI antes de probarlo.
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = join(import.meta.dir, "../../..");
let built: Promise<string> | undefined;

async function build(): Promise<string> {
  const binary = join(root, "dist", process.platform === "win32" ? "foco.exe" : "foco");
  // Uno anterior no vale: se prueba el que sale de este código.
  await rm(binary, { force: true });
  const child = Bun.spawn([process.execPath, "run", "cli:build"], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`«bun run cli:build» ha salido con ${code}:\n${out}${err}`);
  if (!(await Bun.file(binary).exists())) throw new Error(`«bun run cli:build» no deja ${binary}`);
  return binary;
}

export function compiledBinary(): Promise<string> {
  const given = process.env["FOCO_BIN"];
  if (given) return Promise.resolve(resolve(given));
  return (built ??= build());
}
