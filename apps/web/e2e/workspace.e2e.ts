// workspace.create-and-land (E2E): quien confirma su email llega a crear su workspace; al crearlo,
// el workspace queda activo y se ve su inicio; quien no puede crear no ve la página (404) y llega a
// lo compartido. Filas 54 y 59 del plan de la fase 0.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { E2E_PASSWORD, WEB_URL } from "./support/env";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

async function confirm(page: Page, email: string) {
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
}

async function activeWorkspace(page: Page): Promise<string | null> {
  const response = await page.request.get("/api/auth/get-session?disableCookieCache=true");
  const body = (await response.json()) as { session?: { activeOrganizationId?: string | null } };
  return body.session?.activeOrganizationId ?? null;
}

test.describe("workspace.create-and-land", () => {
  test("confirmar lleva a crear el workspace; crearlo lo activa y lleva a su inicio", async ({
    page,
    browser,
  }) => {
    await signUp(page, "yago@foco.test");
    await confirm(page, "yago@foco.test");
    await page.waitForURL("**/w/nuevo");
    await expect(page.getByRole("heading", { name: "Nuevo workspace" })).toBeVisible();
    // Aún no tiene inicio al que volver.
    await expect(page.getByRole("link", { name: "Volver a Mis tareas" })).toHaveCount(0);
    expect(await textOutsideCatalog(page)).toEqual([]);

    // La clave y la dirección se sugieren desde el nombre; mientras llega la del nombre nuevo, no
    // se puede crear con la del anterior.
    // Un nombre demasiado largo no bloquea el botón: lo dice la validación.
    await page.getByLabel("Nombre").fill("x".repeat(201));
    await page.getByRole("button", { name: "Crear workspace" }).click();
    await expect(
      page.getByText("Escribe un nombre de 1 a 80 caracteres, en una línea."),
    ).toBeVisible();
    await page.getByLabel("Nombre").fill("Taller Zeta");
    await expect(page.getByLabel("Clave")).toHaveValue("TZ");
    await page.getByLabel("Nombre").fill("Estudio Yago");
    await expect(page.getByRole("button", { name: "Crear workspace" })).toBeDisabled();
    await expect(page.getByLabel("Clave")).toHaveValue("EY");
    await expect(page.getByRole("button", { name: "Crear workspace" })).toBeEnabled();
    await expect(page.getByText("Las tareas se verán como EY-1, EY-2.")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "/w/" })).toHaveText(
      `${new URL(WEB_URL).host}/w/estudio-yago`,
    );
    // Si activarlo falla, el workspace ya existe: se reintenta abrirlo, sin crearlo otra vez.
    await page.route("**/api/trpc/session.setActive**", (route) => route.abort(), {
      times: 1,
    });
    await page.getByRole("button", { name: "Crear workspace" }).click();
    await expect(
      page.getByText("El workspace está creado, pero no se ha podido abrir. Vuelve a intentarlo."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Abrir el workspace" }).click();
    // Tras crear, el paso de invitar personas (ahora o más tarde), y de ahí al inicio.
    await page.waitForURL("**/w/estudio-yago/ajustes/personas?nuevo=1");
    await expect(
      page.getByText("Workspace creado. Invita a tu equipo ahora o hazlo más tarde."),
    ).toBeVisible();
    expect(await textOutsideCatalog(page)).toEqual([]);
    await page.getByRole("main").getByRole("link", { name: "Ir a Mis tareas" }).first().click();
    await page.waitForURL("**/me?w=estudio-yago");
    await expect(page.getByRole("heading", { name: "Mis tareas" })).toBeVisible();
    await expect(page.getByRole("main").getByText("Estudio Yago", { exact: true })).toBeVisible();
    expect(await textOutsideCatalog(page)).toEqual([]);
    const workspaceId = await activeWorkspace(page);
    expect(workspaceId).not.toBeNull();

    // Una clave ocupada se dice en su campo, con el foco en él.
    await page.goto("/w/nuevo");
    await page.getByLabel("Nombre").fill("Otro de Yago");
    await page.getByLabel("Clave").fill("ey");
    await page.getByRole("button", { name: "Crear workspace" }).click();
    await expect(page.getByText("Esa clave ya la usa otro workspace. Elige otra.")).toBeVisible();
    await expect(page.getByLabel("Clave")).toBeFocused();
    await page.getByRole("link", { name: "Volver a Mis tareas" }).click();
    await page.waitForURL("**/me");

    // Si la sugerencia falla, se dice, la clave queda vacía y se puede crear escribiéndola.
    await page.route("**/api/trpc/workspaces.suggestKey**", (route) => route.abort());
    await page.goto("/w/nuevo");
    await page.getByLabel("Nombre").fill("Sin Sugerencia");
    await expect(
      page.getByText("No se ha podido sugerir la clave", { exact: false }),
    ).toBeVisible();
    await expect(page.getByLabel("Clave")).toHaveValue("");
    await page.getByLabel("Clave").fill("ss");
    await page.getByRole("button", { name: "Crear workspace" }).click();
    await page.waitForURL("**/ajustes/personas?nuevo=1");
    await page.goto("/me");
    await expect(page.getByRole("main").getByText("Sin Sugerencia", { exact: true })).toBeVisible();
    await page.unroute("**/api/trpc/workspaces.suggestKey**");

    // Entrar de nuevo, en otro navegador, lleva al mismo inicio (fila 59).
    const again = await browser.newPage();
    await again.goto("/entrar");
    await again.getByLabel("Email").fill("yago@foco.test");
    await again.getByLabel("Contraseña").fill(E2E_PASSWORD);
    await again.getByRole("button", { name: "Entrar" }).click();
    await again.waitForURL("**/me");
    await expect(again.getByRole("main").getByText("Estudio Yago", { exact: true })).toBeVisible();
    // Esa sesión nueva no tenía activo: el inicio lo fija.
    await expect.poll(() => activeWorkspace(again)).toBe(workspaceId);
    await again.close();

    // Alguien invitado (fuera de la lista permitida) que aún no aceptó: sin opción de crear.
    const invited = await page.request.post("/api/trpc/invitations.create", {
      headers: { origin: WEB_URL },
      data: { workspaceId, email: "zoe@foco.test", role: "member" },
    });
    expect(invited.status()).toBe(200);
    const zoe = await browser.newPage();
    await signUp(zoe, "zoe@foco.test");
    await confirm(zoe, "zoe@foco.test");
    // Confirmar la devuelve a su invitación (FLUJO §1); lo compartido sigue vacío.
    await zoe.waitForURL("**/invitacion/*");
    await zoe.goto("/compartido");
    await expect(zoe.getByRole("heading", { name: "Compartido conmigo" })).toBeVisible();
    await expect(zoe.getByText("Aún no te han compartido nada.")).toBeVisible();
    expect(await textOutsideCatalog(zoe)).toEqual([]);
    const response = await zoe.goto("/w/nuevo");
    expect(response?.status()).toBe(404);
    await zoe.close();
  });
});
