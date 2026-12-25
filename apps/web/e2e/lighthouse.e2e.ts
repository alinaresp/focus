// Lighthouse CI (PRD C4): accesibilidad de 95 o más en cada pantalla, con la emulación de móvil que
// trae. Usa el servidor y la sesión de los E2E; axe ya mira el detalle en a11y y mobile.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { mutate } from "./support/api";
import { setUpBoard } from "./support/board";
import { WEB_URL } from "./support/env";
import { expect, test } from "./support/test";

const MIN_SCORE = 0.95;
const LHCI = join(import.meta.dirname, "../../../node_modules/@lhci/cli/src/cli.js");

/** Ejecuta `lhci` y devuelve su código y lo que ha escrito. */
function lhci(command: string, cwd: string): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [LHCI, command, "--config=lighthouserc.json"], { cwd });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, output }));
  });
}

test("a11y.lighthouse: 95 o más en accesibilidad en las pantallas con y sin sesión", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  const { slug, workspaceId, project, task, url } = await setUpBoard(page, "saul@foco.test", "SAU");
  const session = await page.context().cookies(WEB_URL);
  const { invitationId } = await mutate<{ invitationId: string }>(page, "invitations.create", {
    workspaceId,
    email: "invitada-lighthouse@foco.test",
    role: "member",
  });
  const settings = `/w/${slug}/ajustes`;
  // Cada grupo, en su propio Chrome y a la vez: la nota de accesibilidad no depende de la velocidad.
  const groups = [
    {
      name: "sin-sesion",
      cookies: [],
      paths: ["/entrar", "/registro", "/recuperar", "/verificar", `/invitacion/${invitationId}`],
    },
    { name: "tablero", cookies: session, paths: [url, `${url}?vista=lista`, `/t/${task.key}`] },
    {
      name: "workspace",
      cookies: session,
      paths: [
        "/me",
        "/compartido",
        "/w/nuevo",
        `/w/${slug}/p/${project.slug}`,
        `/w/${slug}/papelera`,
      ],
    },
    {
      name: "ajustes",
      cookies: session,
      paths: [
        `${settings}/general`,
        `${settings}/personas`,
        `${settings}/propiedad`,
        "/ajustes/cuenta",
        "/ajustes/atajos",
      ],
    },
  ];
  const audit = async ({ name, cookies, paths }: (typeof groups)[number]) => {
    const cwd = testInfo.outputPath(name);
    mkdirSync(cwd, { recursive: true });
    // La sesión va en las cookies del navegador y no como cabecera: así las renueva como cualquiera.
    const profile = mkdtempSync(join(tmpdir(), "foco-lighthouse-"));
    const chrome = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      args: ["--remote-debugging-port=0"],
    });
    await chrome.addCookies(cookies);
    const port = Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
    writeFileSync(
      join(cwd, "lighthouserc.json"),
      JSON.stringify({
        ci: {
          collect: {
            url: paths.map((path) => `${WEB_URL}${path}`),
            numberOfRuns: 1,
            chromePath: chromium.executablePath(),
            settings: {
              onlyCategories: ["accessibility"],
              // Solo se mira la accesibilidad: sin simular una red lenta.
              throttlingMethod: "provided",
              // Un móvil de 412 px, alto para que quepa la página: un control a medias bajo la barra
              // inferior no es un control pequeño.
              screenEmulation: { mobile: true, width: 412, height: 3000, deviceScaleFactor: 1 },
              port,
            },
          },
          assert: {
            assertions: { "categories:accessibility": ["error", { minScore: MIN_SCORE }] },
          },
        },
      }),
    );
    const collected = await lhci("collect", cwd);
    await chrome.close();
    rmSync(profile, { recursive: true, force: true });
    expect(collected.code, collected.output).toBe(0);
    // Cada informe es de la pantalla pedida, no de «Entrar» ni de un error.
    const reports = readdirSync(join(cwd, ".lighthouseci"))
      .filter((file) => /^lhr-.*\.json$/.test(file))
      .map(
        (file) =>
          JSON.parse(readFileSync(join(cwd, ".lighthouseci", file), "utf8")) as {
            finalDisplayedUrl: string;
            categories: { accessibility: { score: number | null } };
          },
      );
    expect(reports.map((report) => report.finalDisplayedUrl.replace(WEB_URL, "")).sort()).toEqual(
      [...paths].sort(),
    );
    const asserted = await lhci("assert", cwd);
    expect(asserted.code, asserted.output).toBe(0);
    for (const report of reports) {
      console.log(
        `${report.finalDisplayedUrl.replace(WEB_URL, "")}: ${report.categories.accessibility.score}`,
      );
    }
  };
  await Promise.all(groups.map(audit));
});
