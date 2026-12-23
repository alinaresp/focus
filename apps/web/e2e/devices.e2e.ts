// PRD C4 en los dos teléfonos de referencia: Pixel 7 en Chromium e iPhone SE en WebKit, el motor de
// Safari. Entrar, crear, abrir y mover una tarea, sin controles pequeños ni desbordamiento horizontal.
// Arrastrar con pulsación larga no se puede emular: se prueba en un teléfono real.
import { devices } from "@playwright/test";
import { setUpBoard } from "./support/board";
import { E2E_PASSWORD, WEB_URL } from "./support/env";
import { expect, test } from "./support/test";
import { overflow, smallTargets } from "./support/touch";

const PHONES = [
  { device: "Pixel 7", engine: "chromium", email: "ines@foco.test", key: "INE" },
  { device: "iPhone SE (3rd gen)", engine: "webkit", email: "ximena@foco.test", key: "XIM" },
] as const;

for (const { device, engine, email, key } of PHONES) {
  test(`mobile.reference-devices › ${device} (${engine})`, async ({
    page: desktop,
    playwright,
    extraHTTPHeaders,
  }) => {
    test.setTimeout(120_000);
    const { url, slug } = await setUpBoard(desktop, email, key);
    const browser = await playwright[engine].launch();
    const context = await browser.newContext({
      ...devices[device],
      baseURL: WEB_URL,
      locale: "es-ES",
      extraHTTPHeaders: extraHTTPHeaders ?? {},
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const fits = async (where: string) => {
      expect(await overflow(page), where).toBe(0);
      expect(await smallTargets(page), where).toEqual([]);
    };
    try {
      await page.goto(url);
      await page.waitForURL("**/entrar?volver=**");
      await fits("entrar");
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Contraseña").fill(E2E_PASSWORD);
      await page.getByRole("button", { name: "Entrar" }).tap();
      await page.waitForURL(`**${url}`);

      const column = (name: string) =>
        page.getByRole("region", { name: `Columna ${name}`, exact: true });
      await expect(column("Por hacer")).toBeInViewport();
      await fits("tablero");
      await column("Por hacer").getByRole("button", { name: "Nueva tarea en Por hacer" }).tap();
      await page.getByLabel("Título de la tarea").fill("Desde el teléfono");
      await page.getByLabel("Título de la tarea").press("Enter");
      const card = page.getByRole("article").filter({ hasText: "Desde el teléfono" });
      await expect(card).toBeVisible();

      // Mover sin arrastrar.
      await card.getByRole("button", { name: /^Acciones de / }).tap();
      await page.getByRole("button", { name: "Mover a…" }).tap();
      const sheet = page.getByRole("dialog");
      await fits("Mover a");
      await sheet.getByRole("radio", { name: /En progreso/ }).check();
      await sheet.getByRole("button", { name: "Mover", exact: true }).tap();
      await expect(column("En progreso").getByRole("article")).toContainText("Desde el teléfono");

      await card.getByRole("link").tap();
      await page.waitForURL("**/t/**");
      const panel = page.getByRole("dialog");
      await expect(panel.getByRole("heading", { name: "Desde el teléfono" })).toBeVisible();
      await fits("tarea");
      await panel.getByRole("button", { name: "Volver al tablero" }).tap();
      await page.waitForURL(`**${url}`);

      for (const path of [`${url}?vista=lista`, "/me", `/w/${slug}/papelera`]) {
        await page.goto(path);
        await expect(page.getByRole("navigation", { name: "Secciones" })).toBeVisible();
        await fits(path);
      }
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  });
}
