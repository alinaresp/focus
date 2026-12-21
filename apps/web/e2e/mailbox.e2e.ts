// email.dev-mailbox-absent-in-production: con el mismo build, FOCO_ENV=production no tiene
// /dev/buzon (404) y sin RESEND_API_KEY el servidor no arranca; con FOCO_ENV=test el buzón existe.
import { expect, test } from "@playwright/test";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PRODUCTION_URL } from "./support/env";

test("/dev/buzon existe con FOCO_ENV=test y da 404 en producción", async ({ request }) => {
  expect((await request.get("/dev/buzon")).status()).toBe(200);
  expect((await request.get(`${PRODUCTION_URL}/dev/buzon`)).status()).toBe(404);
});

test("en producción, sin RESEND_API_KEY el servidor no arranca y dice por qué", async () => {
  const web = fileURLToPath(new URL("..", import.meta.url));
  // Entorno explícito, sin heredar: así no llega ninguna clave del proceso de los tests.
  const child = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", "3102"], {
    cwd: web,
    env: {
      PATH: process.env["PATH"] ?? "",
      HOME: process.env["HOME"] ?? "/tmp",
      NODE_ENV: "production",
      FOCO_ENV: "production",
      DATABASE_URL: process.env["E2E_DATABASE_URL"] ?? "",
      APP_URL: "http://localhost:3102",
      BETTER_AUTH_SECRET: "secreto-de-los-e2e-con-mas-de-32-caracteres",
      EMAIL_FROM: "Foco <foco@foco.test>",
      FOCO_SIGNUP_EMAILS: "olga@foco.test",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
  const code = await new Promise<number | null>((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve(null);
    }, 30_000);
    child.on("exit", (exitCode) => {
      clearTimeout(timer);
      resolve(exitCode);
    });
  });
  expect(code).toBe(1);
  expect(output).toContain("RESEND_API_KEY: falta (obligatoria en producción)");
});
