// Barra lateral y estructura (FLUJO §7, DESIGN-SYSTEM §5): el owner crea, renombra, archiva y borra;
// un member crea y renombra pero no ve archivar ni borrar (can.member-creates-structure-not-manages,
// E2E: controles visibles según el rol). Las acciones se comprueban de nuevo en `core`.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { WEB_URL } from "./support/env";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

async function confirm(page: Page, email: string) {
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
}

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Navegación principal" });

async function createIn(page: Page, trigger: string, field: string, name: string) {
  const nav = sidebar(page);
  await nav.getByRole("button", { name: trigger }).click();
  await nav.getByLabel(field).fill(name);
  await nav.getByRole("button", { name: "Crear", exact: true }).click();
}

test("can.member-creates-structure-not-manages: controles de la barra lateral según el rol", async ({
  page,
  browser,
}) => {
  // Dana crea su workspace e invita a Elio como member.
  await signUp(page, "dana@foco.test");
  await confirm(page, "dana@foco.test");
  await page.waitForURL("**/w/nuevo");
  await page.getByLabel("Nombre").fill("Estudio Dana");
  await expect(page.getByRole("status").filter({ hasText: "/w/" })).toBeVisible();
  await page.getByRole("button", { name: "Crear workspace" }).click();
  await page.waitForURL("**/ajustes/personas?nuevo=1");
  await page.getByLabel("Email", { exact: true }).fill("elio@foco.test");
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(page.getByText("Pendientes · 1")).toBeVisible();

  // El owner crea proyecto, carpeta y tablero desde la barra lateral.
  await page.goto("/me");
  const nav = sidebar(page);
  await expect(nav.getByText("Aún no hay proyectos.")).toBeVisible();
  // Tablet: cerrar el panel de proyectos devuelve el foco a su botón.
  await page.setViewportSize({ width: 800, height: 900 });
  const projectsButton = page.getByRole("button", { name: "Proyectos", exact: true });
  await projectsButton.click();
  await page.getByRole("button", { name: "Ocultar proyectos" }).press("Enter");
  await expect(projectsButton).toBeFocused();
  await projectsButton.click();
  await page.keyboard.press("Escape");
  await expect(projectsButton).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 720 });
  await createIn(page, "Nuevo proyecto", "Nombre del proyecto", "Lanzamiento");
  await page.waitForURL("**/w/estudio-dana/p/lanzamiento");
  await expect(page.getByRole("heading", { level: 1, name: "Lanzamiento" })).toBeVisible();
  await nav.getByRole("button", { name: "Acciones de Lanzamiento" }).click();
  await expect(nav.getByRole("button", { name: "Archivar" })).toBeVisible();
  await nav.getByRole("button", { name: "Nueva carpeta" }).click();
  await nav.getByLabel("Nombre de la carpeta").fill("Diseño");
  await nav.getByRole("button", { name: "Crear", exact: true }).click();
  await expect(nav.getByText("Diseño", { exact: true })).toBeVisible();
  await nav.getByRole("button", { name: "Acciones de Diseño" }).click();
  await nav.getByRole("button", { name: "Nuevo tablero" }).click();
  await nav.getByLabel("Nombre del tablero").fill("Bocetos");
  await nav.getByRole("button", { name: "Crear", exact: true }).click();
  await page.waitForURL("**/p/lanzamiento/b/bocetos");
  await expect(nav.getByRole("link", { name: "Bocetos" })).toHaveAttribute("aria-current", "page");
  // Un nombre vacío se explica junto al campo.
  await nav.getByRole("button", { name: "Acciones de Bocetos" }).click();
  await nav.getByRole("button", { name: "Renombrar" }).click();
  await nav.getByLabel("Nuevo nombre").fill("   ");
  await nav.getByRole("button", { name: "Guardar" }).click();
  await expect(
    nav.getByText("Escribe un nombre de 1 a 80 caracteres, en una línea."),
  ).toBeVisible();
  await nav.getByLabel("Nuevo nombre").press("Escape");
  expect(await textOutsideCatalog(page)).toEqual([]);

  // Elio acepta la invitación.
  const elio = await browser.newPage();
  const invitationLink = await linkFromMailbox(elio, "elio@foco.test", "/invitacion/");
  const invitationId = new URL(invitationLink).pathname.split("/").at(-1)!;
  await signUp(elio, "elio@foco.test");
  await confirm(elio, "elio@foco.test");
  await elio.waitForURL(`**/invitacion/${invitationId}`);
  const accepted = await elio.request.post("/api/trpc/invitations.accept", {
    headers: { origin: WEB_URL },
    data: { invitationId },
  });
  expect(accepted.status()).toBe(200);

  // Como member: crea y renombra; ni archivar ni borrar.
  await elio.goto("/w/estudio-dana/p/lanzamiento/b/bocetos");
  const elioNav = sidebar(elio);
  await expect(elioNav.getByRole("button", { name: "Nuevo proyecto" })).toBeVisible();
  await elioNav.getByRole("button", { name: "Acciones de Lanzamiento" }).click();
  await expect(elioNav.getByRole("button", { name: "Nuevo tablero" })).toBeVisible();
  await expect(elioNav.getByRole("button", { name: "Renombrar" })).toBeVisible();
  await expect(elioNav.getByRole("button", { name: "Archivar" })).toHaveCount(0);
  await elioNav.getByRole("button", { name: "Acciones de Lanzamiento" }).click();
  await elioNav.getByRole("button", { name: "Acciones de Bocetos" }).click();
  await expect(elioNav.getByRole("button", { name: "Renombrar" })).toBeVisible();
  await expect(elioNav.getByRole("button", { name: "Borrar" })).toHaveCount(0);
  await elioNav.getByRole("button", { name: "Acciones de Bocetos" }).click();
  await elioNav.getByRole("button", { name: "Acciones de Diseño" }).click();
  await expect(elioNav.getByRole("button", { name: "Borrar" })).toHaveCount(0);
  // Y si lo intenta igualmente por la API, `core` lo niega.
  const projectId = await elio.evaluate(async () => {
    const response = await fetch(
      `/api/trpc/workspaces.structure?input=${encodeURIComponent(JSON.stringify({ slug: "estudio-dana" }))}`,
    );
    const body = (await response.json()) as {
      result: { data: { projects: { projectId: string }[] } };
    };
    return body.result.data.projects[0]!.projectId;
  });
  const archived = await elio.request.post("/api/trpc/projects.archive", {
    headers: { origin: WEB_URL },
    data: { projectId },
  });
  expect(archived.status()).toBe(403);
  expect(await textOutsideCatalog(elio)).toEqual([]);

  // Un proyecto que no existe, o una dirección imposible, es la 404 normal.
  expect((await elio.goto("/w/estudio-dana/p/no-existe"))?.status()).toBe(404);
  expect((await elio.goto(`/w/${"x".repeat(80)}/p/lanzamiento`))?.status()).toBe(404);

  // El owner archiva el proyecto: sale de la lista y queda en «Proyectos archivados».
  await page.goto("/w/estudio-dana/p/lanzamiento");
  await nav.getByRole("button", { name: "Acciones de Lanzamiento" }).click();
  await nav.getByRole("button", { name: "Archivar" }).click();
  await nav.getByRole("button", { name: "Archivar" }).click();
  await expect(
    page.getByText("Proyecto archivado: se puede consultar, pero no cambiar."),
  ).toBeVisible();
  await expect(nav.getByRole("button", { name: "Proyectos archivados" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});
