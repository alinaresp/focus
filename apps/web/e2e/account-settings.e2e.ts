// Ajustes de la cuenta y salidas (F2-T14j, FLUJO §1): cambiar nombre, handle, zona y contraseña;
// ver y cerrar las demás sesiones; «Cerrar sesión» desde el menú, también para quien no tiene
// workspace; y los enlaces a Mis tareas de cada workspace.
import type { Browser, Page } from "@playwright/test";
import { linkFromMailbox, sessionEmail, signIn, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { violations } from "./support/axe";
import { E2E_PASSWORD, WEB_URL } from "./support/env";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

const NEW_PASSWORD = "farola tijera nevada mudable";

async function confirmed(page: Page, email: string) {
  await signUp(page, email);
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/verificar"));
}

async function workspace(page: Page, name: string, key: string) {
  const created = await mutate<{ workspaceId: string; slug: string }>(page, "workspaces.create", {
    name,
    key,
  });
  await mutate(page, "session.setActive", { workspaceId: created.workspaceId });
  return created;
}

async function check(page: Page, where: string) {
  await expect(page).toHaveTitle(/./);
  expect(await violations(page), where).toEqual([]);
  expect(await textOutsideCatalog(page), where).toEqual([]);
}

/** Otro navegador con la sesión de la misma cuenta. */
async function secondBrowser(browser: Browser, email: string, userAgent?: string) {
  const context = await browser.newContext(userAgent === undefined ? {} : { userAgent });
  const page = await context.newPage();
  expect(await signIn(page, email)).toBe(200);
  return page;
}

const menuOf = (page: Page) => page.getByRole("button", { name: /^Tu cuenta, / });

test("web.account-settings: datos, contraseña y su error, y lo que cambia queda guardado", async ({
  page,
  browser,
}) => {
  await confirmed(page, "bruna@foco.test");
  await workspace(page, "Casa Bruna", "CBR");
  await signUp(await browser.newPage(), "adela@foco.test");

  // Desde el menú de la cuenta, en la barra lateral.
  await page.goto("/me");
  await expect(menuOf(page)).toHaveText(/bruna/);
  await menuOf(page).click();
  await check(page, "/me con el menú de la cuenta");
  await page.keyboard.press("Escape");
  await expect(menuOf(page)).toBeFocused();
  await expect(menuOf(page)).toHaveAttribute("aria-expanded", "false");
  await menuOf(page).click();
  await page.getByRole("link", { name: "Ajustes de la cuenta" }).click();
  await page.waitForURL("**/ajustes/cuenta");
  await check(page, "/ajustes/cuenta");

  // Un handle de otra persona se dice en su campo y no cambia nada.
  await expect(page.getByLabel("Email")).toHaveValue("bruna@foco.test");
  await expect(page.getByLabel("Zona horaria")).toHaveValue("Europe/Madrid");
  await page.getByLabel("Handle").fill("adela");
  await expect(page.getByText("Ya está en uso")).toBeVisible();
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByLabel("Handle")).toBeFocused();
  await check(page, "/ajustes/cuenta con un error");

  await page.getByLabel("Handle").fill("bruna_mar");
  await expect(page.getByText("Disponible")).toBeVisible();
  await page.getByLabel("Nombre").fill("Bruna Mar");
  await page.getByLabel("Zona horaria").selectOption("America/Bogota");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();
  await expect(menuOf(page)).toHaveText(/Bruna Mar/);
  // Guardar refresca el marco, que trae otro nonce: cambiar de tema no choca con la política de la
  // página, que es la de cuando se cargó (lo mira `support/test.ts`).
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.reload();
  await expect(page.getByLabel("Nombre")).toHaveValue("Bruna Mar");
  await expect(page.getByLabel("Handle")).toHaveValue("bruna_mar");
  await expect(page.getByLabel("Zona horaria")).toHaveValue("America/Bogota");

  // Lo que se escribe mientras se guarda sigue ahí, y no se da por guardado.
  const release = Promise.withResolvers<void>();
  await page.route(
    "**/api/auth/update-user",
    async (route) => {
      await release.promise;
      await route.continue();
    },
    { times: 1 },
  );
  await page.getByLabel("Nombre").fill("Bruna Sol");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("button", { name: "Guardando…" })).toBeDisabled();
  await page.getByLabel("Nombre").fill("Bruna Luz");
  release.resolve();
  await expect(menuOf(page)).toHaveText(/Bruna Sol/);
  await expect(page.getByLabel("Nombre")).toHaveValue("Bruna Luz");
  await expect(page.getByText("Cambios guardados.")).toHaveCount(0);
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();
  await expect(menuOf(page)).toHaveText(/Bruna Luz/);

  // La contraseña: sin la actual no cambia; una común tampoco.
  const other = await secondBrowser(browser, "bruna@foco.test");
  const change = page.getByRole("button", { name: "Cambiar contraseña" });
  await page.getByLabel("Contraseña actual").fill("no es la suya de verdad");
  await page.getByLabel("Contraseña nueva").fill(NEW_PASSWORD);
  await change.click();
  await expect(page.getByText("No es tu contraseña actual.")).toBeVisible();
  await expect(page.getByLabel("Contraseña actual")).toBeFocused();
  await page.getByLabel("Contraseña actual").fill(E2E_PASSWORD);
  await page.getByLabel("Contraseña nueva").fill("password123456");
  await change.click();
  await expect(page.getByText("Es una contraseña demasiado común. Elige otra.")).toBeVisible();
  expect(await sessionEmail(other)).not.toBeNull();

  await page.getByLabel("Contraseña nueva").fill(NEW_PASSWORD);
  await change.click();
  await expect(page.getByText("Contraseña cambiada.", { exact: false })).toBeVisible();
  // Quien la cambia sigue dentro, con su workspace; los demás dispositivos, fuera.
  await expect(page.getByRole("listitem").filter({ hasText: "Abierta el" })).toHaveCount(1);
  expect(await sessionEmail(other)).toBeNull();
  await expect
    .poll(async () => (await query<{ activate: boolean }>(page, "workspaces.home")).activate)
    .toBe(false);
  expect(await signIn(other, "bruna@foco.test")).toBe(401);
});

test("web.sign-out-everywhere: cerrar las demás sesiones y la propia", async ({
  page,
  browser,
}) => {
  await confirmed(page, "leire@foco.test");
  await workspace(page, "Casa Leire", "CLE");
  const phone = await secondBrowser(
    browser,
    "leire@foco.test",
    "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  );
  await phone.goto("/me");
  await expect(phone.getByRole("heading", { name: "Mis tareas" })).toBeVisible();

  await page.goto("/ajustes/cuenta");
  const rows = page.getByRole("listitem").filter({ hasText: "Abierta el" });
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Esta sesión");
  await expect(rows.last()).toContainText("Chrome en Android");
  await page.getByRole("button", { name: "Cerrar las demás sesiones" }).click();
  await expect(page.getByText("Tus demás sesiones se han cerrado.")).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Sesiones abiertas" })).toBeFocused();
  await check(page, "/ajustes/cuenta con una sesión");
  // El otro lo sabe sin recargar, y no puede seguir.
  await expect(phone.getByText("Tu sesión se ha cerrado").first()).toBeVisible();
  expect(await sessionEmail(phone)).toBeNull();
  expect(await sessionEmail(page)).not.toBeNull();

  // Si no se puede cerrar la propia, se dice; al cerrarla, ninguna página se abre.
  await page.route("**/api/auth/sign-out", (route) => route.abort(), { times: 1 });
  await menuOf(page).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByText("No se ha podido cerrar la sesión.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.waitForURL("**/entrar");
  expect(await sessionEmail(page)).toBeNull();
  await page.goto("/ajustes/cuenta");
  await page.waitForURL("**/entrar?volver=**");
});

test("web.sign-out-everywhere: sin workspace también hay salida", async ({ page }) => {
  await confirmed(page, "oihane@foco.test");
  await page.goto("/compartido");
  await check(page, "/compartido sin workspace");
  await menuOf(page).click();
  await check(page, "/compartido con el menú");
  await page.getByRole("link", { name: "Ajustes de la cuenta" }).click();
  await page.waitForURL("**/ajustes/cuenta");
  await expect(page.getByLabel("Email")).toHaveValue("oihane@foco.test");
  // Con la sesión cerrada desde otro sitio, guardar deja volver a entrar sin perder lo escrito.
  await page.getByLabel("Nombre").fill("Oihane Mar");
  const closed = await page.request.post("/api/auth/sign-out", {
    headers: { origin: WEB_URL },
    data: {},
  });
  expect(closed.ok()).toBe(true);
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  const sheet = page.getByRole("dialog", { name: "Vuelve a entrar" });
  await sheet.getByLabel("Email", { exact: true }).fill("oihane@foco.test");
  await sheet.getByLabel("Contraseña").fill(E2E_PASSWORD);
  await sheet.getByRole("button", { name: "Entrar" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByLabel("Nombre")).toHaveValue("Oihane Mar");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();
  // Quien puede crear su primer workspace sale desde ahí.
  await page.goto("/w/nuevo");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.waitForURL("**/entrar");
  expect(await sessionEmail(page)).toBeNull();
});

test("web.switch-workspace-order: Mis tareas abre el workspace de su página, no el activo", async ({
  page,
}) => {
  await confirmed(page, "zaida@foco.test");
  const casa = await workspace(page, "Casa Zaida", "CZA");
  const taller = await workspace(page, "Taller Zaida", "TZA");
  const activeName = async () =>
    (await query<{ workspace: { name: string } }>(page, "workspaces.home")).workspace.name;
  const shown = (on: Page, name: string) =>
    expect(on.getByRole("main").getByText(name, { exact: true })).toBeVisible();

  // Las activaciones de esta página se retienen: el activo sigue siendo Taller Zaida.
  const release = Promise.withResolvers<void>();
  await page.route("**/api/trpc/session.setActive**", async (route) => {
    await release.promise;
    await route.continue();
  });
  await page.goto(`/w/${casa.slug}/ajustes/general`);
  const home = page.getByRole("link", { name: "Ir a Mis tareas" });
  const href = (await home.getAttribute("href"))!;
  expect(await activeName()).toBe("Taller Zaida");
  // En otra pestaña, y sin JavaScript de esta página de por medio.
  const tab = await page.context().newPage();
  await tab.goto(href);
  await shown(tab, "Casa Zaida");
  await expect.poll(activeName).toBe("Casa Zaida");
  await tab.close();
  await mutate(page, "session.setActive", { workspaceId: taller.workspaceId });
  await home.click();
  await page.waitForURL(`**${href}`);
  await shown(page, "Casa Zaida");
  expect(await activeName()).toBe("Taller Zaida");
  release.resolve();
  await expect.poll(activeName).toBe("Casa Zaida");
  await page.unroute("**/api/trpc/session.setActive**");

  // El selector lleva al elegido y ofrece crear otro.
  await page.getByRole("button", { name: /^Cambiar de workspace/ }).click();
  await expect(page.getByRole("link", { name: "Nuevo workspace" })).toHaveAttribute(
    "href",
    "/w/nuevo",
  );
  await page.getByRole("button", { name: /Taller Zaida/ }).click();
  await page.waitForURL(`**/me?w=${taller.slug}`);
  await shown(page, "Taller Zaida");
  // Una dirección de otro que no es suyo es el inicio normal, no un error.
  for (const other of ["no-existe", "x".repeat(80)]) {
    await page.goto(`/me?w=${other}`);
    await shown(page, "Taller Zaida");
  }
});

test("web.switch-workspace-order: las páginas de la cuenta enseñan el workspace elegido, también de guest", async ({
  page,
  browser,
}) => {
  // Itsaso invita a Unax, que tiene su propio workspace, a uno solo de sus proyectos.
  await confirmed(page, "itsaso@foco.test");
  const casa = await workspace(page, "Casa Itsaso", "CIT");
  const project = await mutate<{ projectId: string }>(page, "projects.create", {
    workspaceId: casa.workspaceId,
    name: "Obra",
  });
  const { invitationId } = await mutate<{ invitationId: string }>(page, "invitations.create", {
    workspaceId: casa.workspaceId,
    email: "unax@foco.test",
    role: "guest",
    grant: { resourceType: "project", resourceId: project.projectId, level: "view" },
  });
  const guest = await (await browser.newContext()).newPage();
  await confirmed(guest, "unax@foco.test");
  await workspace(guest, "Taller Unax", "TUN");
  await mutate(guest, "invitations.accept", { invitationId });
  await guest.goto("/me");
  const switcher = guest.getByRole("button", { name: /^Cambiar de workspace/ });
  await switcher.click();
  await guest.getByRole("button", { name: /Casa Itsaso/ }).click();
  await guest.waitForURL("**/compartido");
  for (const path of ["/compartido", "/ajustes/cuenta", "/foco"]) {
    await guest.goto(path);
    await expect(switcher, path).toHaveAccessibleName(/Casa Itsaso/);
  }
  // La sesión nueva que deja cambiar la contraseña recupera ese, no el suyo propio.
  await guest.goto("/ajustes/cuenta");
  await guest.getByLabel("Contraseña actual").fill(E2E_PASSWORD);
  await guest.getByLabel("Contraseña nueva").fill(NEW_PASSWORD);
  await guest.getByRole("button", { name: "Cambiar contraseña" }).click();
  await expect(guest.getByText("Contraseña cambiada.", { exact: false })).toBeVisible();
  await expect
    .poll(async () => (await query<{ seenActive: string }>(guest, "workspaces.home")).seenActive)
    .toBe(casa.workspaceId);
});

test("web.controls-wait-for-hydration: antes de hidratar no se marca ni se elige nada", async ({
  page,
  browser,
}) => {
  await confirmed(page, "nahia@foco.test");
  const { workspaceId, slug } = await workspace(page, "Casa Nahia", "CNA");
  const project = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId,
    name: "Casa",
  });
  const board = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Reforma",
  });
  const task = await mutate<{ taskId: string; key: string }>(page, "tasks.create", {
    boardId: board.boardId,
    title: "Pintar",
  });
  const list = await mutate<{ checklistId: string }>(page, "checklists.create", {
    taskId: task.taskId,
    name: "Material",
  });
  await mutate(page, "checklists.addItem", {
    taskId: task.taskId,
    checklistId: list.checklistId,
    text: "Brocha",
  });
  const { invitationId } = await mutate<{ invitationId: string }>(page, "invitations.create", {
    workspaceId,
    email: "otilia@foco.test",
    role: "member",
  });
  const guest = await (await browser.newContext()).newPage();
  await confirmed(guest, "otilia@foco.test");
  await mutate(guest, "invitations.accept", { invitationId });

  // Sin JavaScript la página se queda como sale del servidor. Una casilla o una lista que ya se pudieran
  // tocar enseñarían un cambio que React no conoce: ni se guarda, ni un token nace con él.
  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const still = await context.newPage();
  const controls = "main :is(select, input[type=checkbox], input[type=radio])";
  for (const path of [
    "/ajustes/cuenta",
    "/ajustes/foco",
    "/ajustes/atajos",
    "/ajustes/tokens",
    `/w/${slug}/ajustes/personas`,
    `/w/${slug}/p/${project.slug}/b/${board.slug}?vista=lista`,
    `/t/${task.key}`,
  ]) {
    await still.goto(path);
    if (path === "/ajustes/cuenta") {
      await expect(still.getByLabel("Zona horaria")).toHaveValue("Europe/Madrid");
    }
    expect(await still.locator(controls).count(), path).toBeGreaterThan(0);
    await expect(still.locator(`${controls}:enabled`), path).toHaveCount(0);
  }
  // Hidratada, la primera pulsación ya vale.
  await page.goto("/ajustes/atajos");
  await page.getByLabel("Activar los atajos de una sola tecla").check();
  await expect(page.getByLabel("Tecla para «Mover a»")).toBeEnabled();
});
