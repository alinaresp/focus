// `bun run test:e2e` (servicio `e2e` de compose.dev.yml): crea la base foco_e2e_<aleatorio>, la
// migra, construye la web y el binario `foco`, y corre Playwright contra `next start` (apps/web/playwright.config.ts).
// La base se borra al terminar, también si se interrumpe (Ctrl-C o SIGTERM al parar el contenedor).
// Los argumentos se pasan a `playwright test`.
//
// Los procesos hijos reciben un entorno mínimo y Bun no les carga el .env del clon
// (`--no-env-file`): servidores y tests fijan sus propias variables.
import { type Subprocess, SQL } from "bun";
import { join } from "node:path";

const repo = join(import.meta.dir, "..");
const admin = process.env["E2E_ADMIN_DATABASE_URL"];
if (admin === undefined || admin === "") {
  console.error("test:e2e necesita E2E_ADMIN_DATABASE_URL (la pone el servicio e2e de compose)");
  process.exit(1);
}

const PASSTHROUGH = ["PATH", "HOME", "CI", "TERM", "LANG", "PLAYWRIGHT_BROWSERS_PATH", "DEBUG"];
const baseEnv = Object.fromEntries(
  PASSTHROUGH.flatMap((name) => {
    const value = process.env[name];
    return value === undefined ? [] : [[name, value]];
  }),
);

let current: Subprocess | undefined;
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    interrupted = true;
    current?.kill(signal);
  });
}

async function run(command: string[], env: Record<string, string>): Promise<number> {
  if (interrupted) return 130;
  current = Bun.spawn(command, {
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

const name = `foco_e2e_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
const url = new URL(admin);
url.pathname = `/${name}`;
const sql = new SQL(admin);
await sql.unsafe(`CREATE DATABASE ${name}`);

let code: number;
try {
  const bun = ["bun", "--no-env-file"];
  // El programa y no `db:migrate`, que lee el .env del clon (D67).
  code = await run([...bun, "packages/core/src/db/migrate.ts"], {
    DATABASE_URL: url.toString(),
    LOG_LEVEL: "warn",
  });
  if (code === 0) code = await run([...bun, "run", "build"], {});
  // El binario `foco` que usan la terminal y el asistente de cli.e2e.ts.
  if (code === 0) code = await run([...bun, "run", "cli:build"], {});
  if (code === 0) {
    code = await run(
      [
        "node",
        "node_modules/@playwright/test/cli.js",
        "test",
        "-c",
        "apps/web/playwright.config.ts",
        ...process.argv.slice(2),
      ],
      { E2E_DATABASE_URL: url.toString() },
    );
  }
} finally {
  await sql.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await sql.close();
}
process.exit(code);
