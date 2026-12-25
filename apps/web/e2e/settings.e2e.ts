// Ajustes del workspace (FLUJO §3 y §5): el owner renombra, invita, cambia roles, transfiere y
// borra, confirmando con la clave; un member ve nombre, handle y avatar, sin emails ni acciones
// (can.member-sees-handles-not-emails), y no ve «Propiedad».
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { WEB_URL } from "./support/env";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

async function confirm(page: Page, email: string) {
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
}

async function createWorkspace(page: Page, name: string) {
  await page.goto("/w/nuevo");
  await page.getByLabel("Nombre").fill(name);
  await expect(page.getByRole("button", { name: "Crear workspace" })).toBeEnabled();
  await expect(page.getByRole("status").filter({ hasText: "/w/" })).toBeVisible();
  await page.getByRole("button", { name: "Crear workspace" }).click();
  await page.waitForURL("**/ajustes/personas?nuevo=1");
}

test("can.member-sees-handles-not-emails: el owner gestiona; un member solo ve", async ({
  page,
  browser,
}) => {
  // Abril crea su workspace e invita a Bruno desde Personas.
  await signUp(page, "abril@foco.test");
  await confirm(page, "abril@foco.test");
  await page.waitForURL("**/w/nuevo");
  await createWorkspace(page, "Casa Abril");
  await page.getByLabel("Email", { exact: true }).fill("bruno@foco.test");
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(page.getByText("Invitación enviada a bruno@foco.test.")).toBeVisible();
  await expect(page.getByText("Pendientes · 1")).toBeVisible();
  // Una segunda invitación, cancelada: el enlace deja de valer y desaparece de pendientes.
  await page.getByLabel("Email", { exact: true }).fill("carla@foco.test");
  await page.getByRole("radio", { name: "Administrador" }).check();
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(page.getByText("Pendientes · 2")).toBeVisible();
  await page
    .getByRole("listitem")
    .filter({ hasText: "carla@foco.test" })
    .getByRole("button", { name: "Cancelar invitación" })
    .click();
  await expect(page.getByText("Invitación a carla@foco.test cancelada.")).toBeVisible();
  await expect(page.getByText("Pendientes · 1")).toBeVisible();
  expect(await textOutsideCatalog(page)).toEqual([]);
  // La vuelta al inicio es una zona táctil de 44 px.
  const back = await page.getByRole("link", { name: "Ir a Mis tareas" }).last().boundingBox();
  expect(back?.height).toBeGreaterThanOrEqual(44);
  // Una dirección imposible (más larga de lo que admite un workspace) es la 404 normal.
  expect((await page.goto(`/w/${"x".repeat(80)}/ajustes/general`))?.status()).toBe(404);
  await page.goto("/w/casa-abril/ajustes/personas");

  // Bruno se registra con su invitación y la acepta.
  const bruno = await browser.newPage();
  const invitationLink = await linkFromMailbox(bruno, "bruno@foco.test", "/invitacion/");
  const invitationId = new URL(invitationLink).pathname.split("/").at(-1)!;
  await signUp(bruno, "bruno@foco.test");
  await confirm(bruno, "bruno@foco.test");
  // Sin poder crear workspaces, confirmar el email lo devuelve a su invitación (FLUJO §1).
  await bruno.waitForURL(`**/invitacion/${invitationId}`);
  const accepted = await bruno.request.post("/api/trpc/invitations.accept", {
    headers: { origin: WEB_URL },
    data: { invitationId },
  });
  expect(accepted.status()).toBe(200);

  // Como member: nombres y handles, sin emails ni acciones, y sin «Propiedad».
  await bruno.goto("/w/casa-abril/ajustes/personas");
  const list = bruno.getByRole("main");
  await expect(list.getByText("@abril", { exact: true })).toBeVisible();
  await expect(list.getByText("@bruno", { exact: true })).toBeVisible();
  // Abrir los ajustes del workspace lo hace el activo de su sesión.
  await expect
    .poll(async () => {
      const response = await bruno.request.get("/api/auth/get-session?disableCookieCache=true");
      const body = (await response.json()) as { session?: { activeOrganizationId?: string } };
      return body.session?.activeOrganizationId ?? null;
    })
    .not.toBeNull();
  await expect(list.getByText("abril@foco.test")).toHaveCount(0);
  await expect(list.getByRole("button")).toHaveCount(0);
  await expect(list.getByRole("combobox")).toHaveCount(0);
  await expect(bruno.getByRole("link", { name: "Propiedad" })).toHaveCount(0);
  expect(await textOutsideCatalog(bruno)).toEqual([]);
  expect((await bruno.goto("/w/casa-abril/ajustes/propiedad"))?.status()).toBe(404);
  await bruno.goto("/w/casa-abril/ajustes/general");
  await expect(bruno.getByRole("textbox")).toHaveCount(0);
  await expect(bruno.getByRole("button")).toHaveCount(0);

  // Abril lo ve con email y lo nombra administrador.
  await page.reload();
  const brunoRow = page.getByRole("listitem").filter({ hasText: "@bruno" });
  await expect(brunoRow.getByText("bruno@foco.test", { exact: false })).toBeVisible();
  // Elegir no cambia nada: hace falta «Cambiar rol».
  await brunoRow.getByRole("combobox", { name: "Rol de bruno" }).selectOption("admin");
  await expect(page.getByText("Rol de bruno cambiado.")).toHaveCount(0);
  await brunoRow.getByRole("button", { name: "Cambiar rol" }).click();
  await expect(page.getByText("Rol de bruno cambiado.")).toBeVisible();
  // a11y.focus-returns: su botón ya no está; el foco sigue en su fila. Y al echarse atrás, igual.
  await expect(brunoRow.getByRole("combobox", { name: "Rol de bruno" })).toBeFocused();
  const remove = brunoRow.getByRole("button", { name: "Quitar del workspace" });
  await remove.press("Enter");
  const keep = brunoRow.getByRole("button", { name: "No, mantener" });
  await expect(keep).toBeFocused();
  await keep.press("Enter");
  await expect(remove).toBeFocused();

  // Renombrar.
  await page.getByRole("link", { name: "General" }).click();
  await page.getByLabel("Nombre").fill("Casa de Abril");
  await page.getByRole("button", { name: "Guardar nombre" }).click();
  await expect(page.getByText("Nombre guardado.")).toBeVisible();
  await expect(page.getByText("Casa de Abril", { exact: true }).first()).toBeVisible();

  // Transferir: con la clave equivocada, no; con la buena, Bruno pasa a owner y Abril a admin.
  await page.getByRole("link", { name: "Propiedad" }).click();
  await expect(page.getByRole("radio", { name: "bruno · @bruno" })).toBeChecked();
  await page.getByLabel("Escribe la clave del workspace para confirmar").fill("ZZ");
  await page.getByRole("button", { name: "Transferir la propiedad" }).click();
  await expect(page.getByText("La clave no coincide.")).toBeVisible();
  await page.getByLabel("Escribe la clave del workspace para confirmar").fill("ca");
  await page.getByRole("button", { name: "Transferir la propiedad" }).click();
  await page.waitForURL("**/w/casa-abril/ajustes/general");
  await expect(page.getByRole("link", { name: "Propiedad" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Borrar workspace" })).toHaveCount(0);
  await bruno.goto("/w/casa-abril/ajustes/general");
  await expect(bruno.getByRole("button", { name: "Borrar workspace" })).toBeVisible();

  // Borrar (solo el owner, con la clave): Bruno lo borra y vuelve a su inicio.
  await bruno.getByLabel("Escribe la clave del workspace para confirmar").fill("XX");
  await bruno.getByRole("button", { name: "Borrar workspace" }).click();
  await expect(bruno.getByText("La clave no coincide.")).toBeVisible();
  await bruno.getByLabel("Escribe la clave del workspace para confirmar").fill("CA");
  await bruno.getByRole("button", { name: "Borrar workspace" }).click();
  await bruno.waitForURL("**/compartido");
  expect((await page.goto("/w/casa-abril/ajustes/general"))?.status()).toBe(404);
  await bruno.close();
});
