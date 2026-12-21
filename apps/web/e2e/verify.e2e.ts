// El enlace de verificación (TRD D31): abrirlo no verifica; el botón «Confirmar mi email» sí, abre la
// sesión y lleva a crear workspace. Con RESEND_API_KEY definida y FOCO_ENV=test el email está en el
// buzón local (TRD D32).
import { expect, test } from "@playwright/test";
import { linkFromMailbox, sessionEmail, signIn, signUp } from "./support/account";
import { WEB_URL } from "./support/env";
import { textOutsideCatalog } from "./support/visible-text";

test("abrir el enlace no verifica; pulsar «Confirmar mi email» verifica y entra", async ({
  page,
  browser,
}) => {
  const email = "vera@foco.test";
  await signUp(page, email);

  const link = await linkFromMailbox(page, email, "/verificar?token=");
  expect(await textOutsideCatalog(page)).toEqual([]);
  expect(new URL(link).origin).toBe(WEB_URL);

  // Como en el buzón real: el clic en el enlace del email abre /verificar en una pestaña nueva.
  const opened = page.waitForEvent("popup");
  await page
    .getByRole("listitem")
    .filter({ has: page.getByTestId("mail-to").getByText(email, { exact: true }) })
    .first()
    .frameLocator("iframe")
    .getByRole("link", { name: "Confirmar mi email" })
    .click();
  const verify = await opened;
  await expect(verify.getByRole("button", { name: "Confirmar mi email" })).toBeVisible();
  expect(verify.url()).toBe(link);
  expect(await textOutsideCatalog(verify)).toEqual([]);
  // Solo abierto: sin sesión y la cuenta sigue sin verificar (entrar con contraseña no se puede).
  expect(await sessionEmail(verify)).toBeNull();
  expect(await signIn(verify, email)).toBe(403);

  await verify.getByRole("button", { name: "Confirmar mi email" }).click();
  await verify.waitForURL("**/w/nuevo");
  expect(await sessionEmail(verify)).toEqual({ email, emailVerified: true });
  // En el navegador del alta la contraseña elegida sigue valiendo (TRD D31).
  expect(await signIn(page, email)).toBe(200);

  // El mismo enlace, ya usado, en otro navegador sin sesión: lo dice y no entra.
  const other = await browser.newPage();
  await other.goto(link);
  await other.getByRole("button", { name: "Confirmar mi email" }).click();
  await expect(other.getByText("Este email ya estaba confirmado.", { exact: false })).toBeVisible();
  expect(new URL(other.url()).pathname).toBe("/verificar");
  expect(await sessionEmail(other)).toBeNull();
  expect(await textOutsideCatalog(other)).toEqual([]);
  await other.close();
});

test("con la sesión de otra cuenta abierta, un enlace ya usado no lleva a esa sesión", async ({
  page,
  browser,
}) => {
  // Olga confirma su email en su navegador.
  await signUp(page, "olga@foco.test");
  const olgaLink = await linkFromMailbox(page, "olga@foco.test", "/verificar?token=");
  await page.goto(olgaLink);
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");

  // En otro navegador, con la sesión de Rita abierta, alguien abre el enlace ya usado de Olga.
  const rita = await browser.newPage();
  await signUp(rita, "rita@foco.test");
  await rita.goto(await linkFromMailbox(rita, "rita@foco.test", "/verificar?token="));
  await rita.getByRole("button", { name: "Confirmar mi email" }).click();
  await rita.waitForURL("**/w/nuevo");
  await rita.goto(olgaLink);
  await rita.getByRole("button", { name: "Confirmar mi email" }).click();
  await expect(rita.getByText("Este email ya estaba confirmado.", { exact: false })).toBeVisible();
  expect(new URL(rita.url()).pathname).toBe("/verificar");
  expect((await sessionEmail(rita))?.email).toBe("rita@foco.test");
  await rita.close();
});

test("un enlace con el token manipulado no verifica y lo dice", async ({ page }) => {
  const email = "ivan@foco.test";
  await signUp(page, email);
  const link = new URL(await linkFromMailbox(page, email, "/verificar?token="));
  link.searchParams.set("token", `${link.searchParams.get("token")}x`);
  await page.goto(link.toString());
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await expect(page.getByText("El enlace no es válido o ha caducado.")).toBeVisible();
  expect(await textOutsideCatalog(page)).toEqual([]);
  expect(await sessionEmail(page)).toBeNull();
});

test("sin token, /verificar lo dice y no muestra el botón", async ({ page }) => {
  await page.goto("/verificar");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "El enlace no es válido o ha caducado.",
  );
  await expect(page.getByRole("button")).toHaveCount(0);
  expect(await textOutsideCatalog(page)).toEqual([]);
});
