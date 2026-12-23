// La sesión se cierra con la app abierta (FLUJO, «Estados comunes»): la hoja «Vuelve a entrar» deja
// seguir sin salir de la página ni perder lo que se está escribiendo. Con otra cuenta, la página se
// recarga y no deja ver lo que no es suyo (ui.sign-in-again-keeps-draft).
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { query } from "./support/api";
import { violations } from "./support/axe";
import { setUpBoard } from "./support/board";
import { E2E_PASSWORD, WEB_URL } from "./support/env";
import { settled } from "./support/motion";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

const DRAFT = "Un borrador que no se puede perder";

/** La cierra otra pestaña (o la quita un administrador): esta página no hace nada. */
async function closeSession(page: Page) {
  const response = await page.request.post("/api/auth/sign-out", {
    headers: { origin: WEB_URL },
    data: {},
  });
  expect(response.ok()).toBe(true);
}

test("ui.sign-in-again-keeps-draft: vuelve a entrar sin perder el borrador; otra cuenta recarga", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const { task, url } = await setUpBoard(page, "amparo@foco.test", "AMP");
  await page.goto(url);
  await page.getByRole("link", { name: /^Un título largo/ }).click();
  await page.waitForURL(`**/t/${task.key}`);
  const panel = page.getByRole("dialog").filter({ has: page.getByRole("article") });
  await panel.getByRole("button", { name: "Editar la descripción" }).click();
  const editor = panel.getByRole("textbox", { name: "Descripción" });
  await editor.fill(DRAFT);

  await closeSession(page);
  const sheet = page.getByRole("dialog", { name: "Vuelve a entrar" });

  await test.step("guardar sin sesión abre la hoja, y cerrarla no toca el borrador", async () => {
    await panel.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel("Email", { exact: true })).toBeFocused();
    await settled(page);
    expect(await violations(page)).toEqual([]);
    expect(await textOutsideCatalog(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(editor).toHaveValue(DRAFT);
  });

  await test.step("el aviso la abre; con la contraseña mal lo dice y sigue ahí", async () => {
    await panel.getByRole("button", { name: "Volver a entrar" }).click();
    await sheet.getByLabel("Email", { exact: true }).fill("amparo@foco.test");
    await sheet.getByLabel("Contraseña").fill("no-es-la-mía-seguro");
    await sheet.getByRole("button", { name: "Entrar" }).click();
    await expect(sheet.getByText("Email o contraseña incorrectos.")).toBeVisible();
  });

  await test.step("mientras se entra no se puede cerrar: parecería que se ha cancelado", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/auth/sign-in/email", async (route) => {
      await held;
      await route.fulfill({ status: 401, json: {} });
    });
    await sheet.getByRole("button", { name: "Entrar" }).click();
    await expect(sheet.getByRole("button", { name: "Entrando…" })).toBeDisabled();
    await expect(sheet.getByRole("button", { name: "Ahora no" })).toBeDisabled();
    await page.keyboard.press("Escape");
    release();
    await expect(sheet.getByRole("button", { name: "Ahora no" })).toBeEnabled();
    await expect(sheet).toBeVisible();
    await page.unroute("**/api/auth/sign-in/email");
  });

  await test.step("al entrar sigue todo donde estaba y el borrador se guarda", async () => {
    await sheet.getByLabel("Contraseña").fill(E2E_PASSWORD);
    await sheet.getByRole("button", { name: "Entrar" }).click();
    await expect(sheet).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(`/t/${task.key}`);
    await expect(editor).toHaveValue(DRAFT);
    await expect(page.getByText("Tu sesión se ha cerrado.")).toHaveCount(0);
    await panel.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Editar la descripción" })).toBeVisible();
    const saved = await query<{ descriptionMd: string }>(page, "tasks.get", {
      taskId: task.taskId,
    });
    expect(saved.descriptionMd).toBe(DRAFT);
  });

  await test.step("con otra cuenta la página se recarga y no enseña lo de la anterior", async () => {
    const other = await browser.newContext();
    const theirs = await other.newPage();
    await signUp(theirs, "rocio@foco.test");
    await theirs.goto(await linkFromMailbox(theirs, "rocio@foco.test", "/verificar?token="));
    await theirs.getByRole("button", { name: "Confirmar mi email" }).click();
    await theirs.waitForURL("**/w/nuevo");
    await other.close();

    await closeSession(page);
    await panel.getByRole("button", { name: "Volver a entrar" }).click();
    // Con acceso a lo mismo no saldría la 404: lo que protege el borrador ajeno es la recarga.
    await page.evaluate(() => document.documentElement.setAttribute("data-antes", ""));
    await sheet.getByLabel("Email", { exact: true }).fill("rocio@foco.test");
    await sheet.getByLabel("Contraseña").fill(E2E_PASSWORD);
    await sheet.getByRole("button", { name: "Entrar" }).click();
    await expect(page.getByRole("heading", { name: "No encontramos esto" })).toBeVisible();
    await expect(page.getByText(DRAFT)).toHaveCount(0);
    await expect(page.locator("html[data-antes]")).toHaveCount(0);
  });
});
