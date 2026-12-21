// Aceptar una invitación (FLUJO §4): cuenta nueva con el email fijado, vuelta a la invitación tras
// verificar y aceptar; otra cuenta ve el aviso y puede cerrar sesión
// (auth.invitation-accepted-by-other-email); cancelada o inventada, «ya no es válida».
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { violations } from "./support/axe";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

async function confirm(page: Page, email: string) {
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
}

async function invite(page: Page, email: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(page.getByText(`Invitación enviada a ${email}.`)).toBeVisible();
}

async function checkPage(page: Page, where: string) {
  expect(await violations(page), where).toEqual([]);
  expect(await textOutsideCatalog(page), where).toEqual([]);
}

test("auth.invitation-accepted-by-other-email: crear cuenta, volver y aceptar; otra cuenta no", async ({
  page,
  browser,
}) => {
  // Dalia crea su workspace e invita a Eva y a Fede (ninguno en la lista permitida).
  await signUp(page, "dalia@foco.test");
  await confirm(page, "dalia@foco.test");
  // Sin workspace y en la lista permitida, confirmar lleva a crear uno (con la sesión ya abierta).
  await page.waitForURL("**/w/nuevo");
  await page.getByLabel("Nombre").fill("Casa Dalia");
  await expect(page.getByRole("status").filter({ hasText: "/w/casa-dalia" })).toBeVisible();
  await page.getByRole("button", { name: "Crear workspace" }).click();
  await page.waitForURL("**/ajustes/personas?nuevo=1");
  await invite(page, "eva@foco.test");
  await invite(page, "fede@foco.test");

  // Con la sesión de otra cuenta (la de Dalia): solo el aviso, sin datos de la invitación.
  const fedeLink = await linkFromMailbox(page, "fede@foco.test", "/invitacion/");
  await page.goto(fedeLink);
  await expect(
    page.getByRole("heading", { name: "Esta invitación es para otra cuenta" }),
  ).toBeVisible();
  await expect(page.getByText("fede@foco.test")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Aceptar invitación" })).toHaveCount(0);
  await checkPage(page, "otra cuenta");
  // Cerrar sesión deja la invitación lista para la cuenta invitada.
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("fede@foco.test");

  // Eva, sin cuenta: el alta con su email fijado.
  // Un contexto propio (otro navegador): axe lo necesita creado con `newContext`.
  const evaBrowser = await browser.newContext();
  const eva = await evaBrowser.newPage();
  const evaLink = await linkFromMailbox(eva, "eva@foco.test", "/invitacion/");
  const evaId = new URL(evaLink).pathname.split("/").at(-1)!;
  await eva.goto(evaLink);
  await expect(eva.getByRole("heading", { name: "dalia te invitó a Casa Dalia" })).toBeVisible();
  await expect(eva.getByText("Entrarás como Miembro.")).toBeVisible();
  const email = eva.getByLabel("Email", { exact: true });
  await expect(email).toHaveValue("eva@foco.test");
  await expect(email).toHaveAttribute("readonly", "");
  await expect(eva.getByRole("link", { name: "Entrar y aceptar" })).toHaveAttribute(
    "href",
    `/entrar?volver=${encodeURIComponent(`/invitacion/${evaId}`)}`,
  );
  await checkPage(eva, "sin sesión");
  await eva.getByLabel("Nombre", { exact: true }).fill("Eva");
  await eva.getByLabel("Contraseña").fill("caballo bateria grapa correcta");
  await eva.getByRole("button", { name: "Aceptar y crear cuenta" }).click();
  await expect(eva.getByRole("heading", { name: "Revisa tu email" })).toBeVisible();

  // Tras confirmar el email, de vuelta a la invitación (fila 52), y aceptarla lleva a su inicio.
  await confirm(eva, "eva@foco.test");
  await eva.waitForURL(`**/invitacion/${evaId}`);
  await expect(eva.getByRole("button", { name: "Aceptar invitación" })).toBeVisible();
  await checkPage(eva, "para aceptar");
  // Si activar el workspace falla, se dice y se reintenta solo eso (ya es del workspace).
  await eva.route("**/api/auth/organization/set-active", (route) => route.abort());
  await eva.getByRole("button", { name: "Aceptar invitación" }).click();
  await expect(
    eva.getByText(
      "Ya formas parte del workspace, pero no se ha podido abrir. Vuelve a intentarlo.",
    ),
  ).toBeVisible();
  await eva.unroute("**/api/auth/organization/set-active");
  await eva.getByRole("button", { name: "Abrir el workspace" }).click();
  await eva.waitForURL("**/me");
  await expect(eva.getByText("Casa Dalia", { exact: true })).toBeVisible();

  // Ya aceptada: quien la aceptó lo ve; con otra cuenta o sin sesión, ya no es válida.
  await eva.goto(evaLink);
  await expect(eva.getByRole("heading", { name: "Ya formas parte de Casa Dalia" })).toBeVisible();
  await page.goto(evaLink);
  await expect(
    page.getByRole("heading", { name: "Esta invitación ya no es válida" }),
  ).toBeVisible();
  await checkPage(page, "no válida");

  // Un id inventado o mal formado, lo mismo.
  for (const id of ["0190a000-0000-7000-8000-000000000000", "no-es-un-uuid", "x".repeat(80)]) {
    await page.goto(`/invitacion/${id}`);
    await expect(
      page.getByRole("heading", { name: "Esta invitación ya no es válida" }),
    ).toBeVisible();
  }
  await evaBrowser.close();
});
