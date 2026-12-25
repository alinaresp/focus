// `bun run test:e2e` (servicio `e2e` de compose.dev.yml): construye la web y el binario `foco`, crea la
// base foco_e2e_<aleatorio>, la migra y corre Playwright contra `next start` (apps/web/playwright.config.ts).
// La base se borra al terminar, también si se interrumpe (Ctrl-C o SIGTERM al parar el contenedor).
// Los argumentos se pasan a `playwright test`, menos `--repeat-each=N`, que aquí son N pasadas enteras.
//
// Los procesos hijos reciben un entorno mínimo y Bun no les carga el .env del clon
// (`--no-env-file`): servidores y tests fijan sus propias variables.
import { type Subprocess, SQL } from "bun";
import { join } from "node:path";
import { BUILD, BUN, childEnv, type Plan, planOf } from "./e2e-run";

const repo = join(import.meta.dir, "..");
const admin = process.env["E2E_ADMIN_DATABASE_URL"];
if (admin === undefined || admin === "") {
  console.error("test:e2e necesita E2E_ADMIN_DATABASE_URL (la pone el servicio e2e de compose)");
  process.exit(1);
}

let plan: Plan;
try {
  plan = planOf(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
const baseEnv = childEnv(process.env);

let current: Subprocess | undefined;
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    interrupted = true;
    current?.kill(signal);
  });
}

async function run(command: readonly string[], env: Record<string, string>): Promise<number> {
  if (interrupted) return 130;
  current = Bun.spawn([...command], {
    cwd: repo,
    env: { ...baseEnv, ...env },
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await current.exited;
  current = undefined;
  return interrupted ? 130 : code;
}

// Next lee los .env* de apps/web aunque el entorno del proceso sea otro: con uno presente, los E2E
// no probarían la configuración que fijan.
const webEnvFiles = [
  ...new Bun.Glob(".env*").scanSync({ cwd: join(repo, "apps", "web"), dot: true }),
];
if (webEnvFiles.length > 0) {
  console.error(`test:e2e no corre con ${webEnvFiles.join(", ")} en apps/web: Next los leería.`);
  process.exit(1);
}

/** Una pasada: base nueva, servidores nuevos (los levanta Playwright) y los tests pedidos. */
async function pass(sql: SQL, adminUrl: string): Promise<number> {
  const name = `foco_e2e_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  await sql.unsafe(`CREATE DATABASE ${name}`);
  try {
    // El programa y no `db:migrate`, que lee el .env del clon (D67).
    const code = await run([...BUN, "packages/core/src/db/migrate.ts"], {
      DATABASE_URL: url.toString(),
      LOG_LEVEL: "warn",
    });
    if (code !== 0) return code;
    return await run(
      [
        "node",
        "node_modules/@playwright/test/cli.js",
        "test",
        "-c",
        "apps/web/playwright.config.ts",
        ...plan.args,
      ],
      { E2E_DATABASE_URL: url.toString() },
    );
  } finally {
    await sql.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  }
}

let code = await run(BUILD, {});
// El binario `foco` que usan la terminal y el asistente de cli.e2e.ts.
if (code === 0) code = await run([...BUN, "run", "cli:build"], {});
if (code === 0) {
  const sql = new SQL(admin);
  for (let n = 1; n <= plan.passes && code === 0; n++) {
    if (plan.passes > 1) console.log(`Pasada ${n} de ${plan.passes}`);
    code = await pass(sql, admin);
  }
  await sql.close();
}
process.exit(code);
