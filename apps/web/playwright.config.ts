// E2E contra el build de producción (`next start`, nunca `next dev`: TRD H6). Se lanzan con
// `bun run test:e2e`, que crea la base efímera y construye la web antes. Dos servidores web sobre la
// misma base: el de los tests (FOCO_ENV=test, buzón local aunque haya clave de Resend) y uno de
// producción, para comprobar lo que allí no existe; y el worker de tiempo real, cuyo único origen
// permitido es el de los tests.
import { defineConfig, devices } from "@playwright/test";
import {
  E2E_SIGNUP_EMAILS,
  PRODUCTION_URL,
  SERVER_LOGS,
  WEB_URL,
  WORKER_PORT,
  WORKER_WS_URL,
} from "./e2e/support/env";

const databaseUrl = process.env["E2E_DATABASE_URL"];
if (databaseUrl === undefined || databaseUrl === "") {
  throw new Error("Los E2E se lanzan con `bun run test:e2e`, que crea la base efímera");
}

// Lo que escribe cada servidor va a un archivo junto a las trazas: cli.e2e.ts busca ahí el token, y
// tras un fallo dice qué pasó.
const logged = (name: string, command: string) =>
  `mkdir -p ../../${SERVER_LOGS} && exec ${command} > ../../${SERVER_LOGS}/${name}.log 2>&1`;
const start = (name: string, url: string) =>
  logged(name, `node node_modules/next/dist/bin/next start -p ${new URL(url).port}`);

const common = {
  DATABASE_URL: databaseUrl,
  BETTER_AUTH_SECRET: "secreto-de-los-e2e-con-mas-de-32-caracteres",
  EMAIL_FROM: "Foco <foco@foco.test>",
  FOCO_SIGNUP_EMAILS: E2E_SIGNUP_EMAILS.join(","),
  // Una clave definida: con FOCO_ENV=test el envío va igualmente al buzón (TRD D32).
  RESEND_API_KEY: "re_e2e_nunca_se_usa",
  NEXT_TELEMETRY_DISABLED: "1",
  // Todo lo que se puede registrar: lo que no debe salir en un log no sale con ningún nivel.
  LOG_LEVEL: "debug",
};

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  // Fuera de apps/web: nada se escribe junto a la web mientras corre.
  outputDir: "../../test-results",
  reporter: [["list"], ["html", { outputFolder: "../../playwright-report", open: "never" }]],
  forbidOnly: process.env["CI"] !== undefined,
  workers: 1,
  use: { baseURL: WEB_URL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      name: "web",
      command: start("web", WEB_URL),
      url: `${WEB_URL}/api/auth/ok`,
      env: {
        ...common,
        FOCO_ENV: "test",
        APP_URL: WEB_URL,
        WORKER_URL: `http://localhost:${WORKER_PORT}`,
        WS_PUBLIC_URL: WORKER_WS_URL,
      },
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM", timeout: 2000 },
    },
    {
      name: "worker",
      // Sin el .env del clon: el worker solo ve las variables de aquí.
      command: logged("worker", "bun --no-env-file ../worker/src/main.ts"),
      url: `http://localhost:${WORKER_PORT}/health`,
      env: {
        ...common,
        FOCO_ENV: "test",
        APP_URL: WEB_URL,
        WORKER_PORT: String(WORKER_PORT),
        WS_PATH: "/ws",
      },
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM", timeout: 2000 },
    },
    {
      name: "web-produccion",
      command: start("web-produccion", PRODUCTION_URL),
      url: `${PRODUCTION_URL}/api/auth/ok`,
      // Sin worker: en este servidor, el agregado de salud ve el worker caído.
      env: {
        ...common,
        FOCO_ENV: "production",
        APP_URL: PRODUCTION_URL,
        WORKER_URL: "http://localhost:3119",
      },
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM", timeout: 2000 },
    },
  ],
});
