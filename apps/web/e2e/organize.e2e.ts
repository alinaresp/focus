// F2-T14l: el primer proyecto desde Mis tareas, mover un tablero de carpeta, renombrar un tag y
// a11y.focus-returns: al cerrar cada formulario o confirmación, el foco vuelve a su botón y, si su
// fila ya no está, al título de su lista. Todo con el teclado.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { violations } from "./support/axe";
import { setUpBoard } from "./support/board";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Navegación principal" });

test("sin proyectos, Mis tareas ofrece crear el primero", async ({ page }) => {
  await signUp(page, "garbi@foco.test");
  await page.goto(await linkFromMailbox(page, "garbi@foco.test", "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");
  await mutate(page, "workspaces.create", { name: "Casa Garbi", key: "GAR" });
  // En un teléfono, donde la barra lateral está plegada.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/me");
  await expect(page.getByRole("heading", { name: "Crea tu primer proyecto" })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  expect(await textOutsideCatalog(page)).toEqual([]);
  const name = page.getByLabel("Nombre del proyecto");
  await name.fill("  ");
  await name.press("Enter");
  await expect(
    page.getByText("Escribe un nombre de 1 a 80 caracteres, en una línea."),
  ).toBeVisible();
  await expect(name).toBeFocused();
  await name.fill("Mudanza");
  await name.press("Enter");
  await page.waitForURL("**/w/casa-garbi/p/mudanza");
  await page.goto("/me");
  await expect(page.getByText("No tienes tareas asignadas.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Crea tu primer proyecto" })).toHaveCount(0);
});

test("a11y.focus-returns: el foco no se pierde al mover, renombrar, cancelar ni borrar", async ({
  page,
}) => {
  const { url, slug, project, workspaceId, task } = await setUpBoard(
    page,
    "olalla@foco.test",
    "OLA",
  );
  await mutate(page, "folders.create", { projectId: project.projectId, name: "Planta baja" });
  await mutate(page, "boards.create", { projectId: project.projectId, name: "Vacío" });
  await page.goto(`/w/${slug}/p/${project.slug}`);
  const nav = sidebar(page);
  const placeOf = async (name: string) => {
    const { projects } = await query<{
      projects: { folders: { name: string; boards: { name: string }[] }[] }[];
    }>(page, "workspaces.structure", { slug });
    return (
      projects[0]!.folders.find((folder) => folder.boards.some((one) => one.name === name))?.name ??
      null
    );
  };
  const actions = (name: string) => nav.getByRole("button", { name: `Acciones de ${name}` });
  const choose = async (name: string, action: string) => {
    await actions(name).press("Enter");
    await nav.getByRole("button", { name: action, exact: true }).press("Enter");
  };

  // Mover dentro de una carpeta y fuera de ella: la fila cambia de sitio y su botón sigue teniendo el
  // foco. La dirección no cambia.
  await choose("Obra", "Mover a carpeta");
  const folder = nav.getByLabel("Carpeta de Obra");
  await expect(folder).toBeFocused();
  await expect(folder).toHaveValue("");
  expect(await violations(page)).toEqual([]);
  expect(await textOutsideCatalog(page)).toEqual([]);
  await folder.selectOption({ label: "Planta baja" });
  await nav.getByRole("button", { name: "Mover", exact: true }).press("Enter");
  await expect.poll(() => placeOf("Obra")).toBe("Planta baja");
  const inside = nav.getByRole("listitem").filter({ hasText: "Planta baja" }).last();
  await expect(inside.getByRole("link", { name: "Obra" })).toBeVisible();
  await expect(actions("Obra")).toBeFocused();
  expect((await page.request.get(url)).status()).toBe(200);
  await choose("Obra", "Mover a carpeta");
  await folder.selectOption({ label: "Sin carpeta" });
  await nav.getByRole("button", { name: "Mover", exact: true }).press("Enter");
  await expect.poll(() => placeOf("Obra")).toBeNull();
  await expect(actions("Obra")).toBeFocused();

  // Cancelar un formulario o una confirmación.
  await choose("Obra", "Renombrar");
  await expect(nav.getByLabel("Nuevo nombre")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(actions("Obra")).toBeFocused();
  await choose("Vacío", "Borrar");
  const cancel = nav.getByRole("button", { name: "Cancelar" });
  await expect(cancel).toBeFocused();
  await expect(cancel).toHaveAccessibleDescription(/Se borra el tablero Vacío/);
  await cancel.press("Enter");
  await expect(actions("Vacío")).toBeFocused();
  // Borrado, su fila ya no está: el foco pasa al título de la lista.
  await choose("Vacío", "Borrar");
  await nav.getByRole("button", { name: "Borrar", exact: true }).press("Enter");
  await expect(actions("Vacío")).toHaveCount(0);
  await expect(nav.getByRole("heading", { name: "Proyectos" })).toBeFocused();
  await nav.getByRole("button", { name: "Nuevo proyecto" }).press("Enter");
  await expect(nav.getByLabel("Nombre del proyecto")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(nav.getByRole("button", { name: "Nuevo proyecto" })).toBeFocused();

  // Personas: cancelar una invitación quita su fila.
  await mutate(page, "invitations.create", {
    workspaceId,
    email: "nadie@foco.test",
    role: "member",
  });
  await page.goto(`/w/${slug}/ajustes/personas`);
  await page.getByRole("button", { name: "Cancelar invitación" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Pendientes · 0" })).toBeFocused();

  // Un tag se renombra donde se elige, y cambia en la tarea.
  await mutate(page, "tags.create", { workspaceId, name: "pronto" });
  await page.goto(`/t/${task.key}`);
  await page.getByRole("button", { name: "Cambiar tags" }).press("Enter");
  const rename = page.getByRole("button", { name: "Renombrar el tag urgente" });
  await rename.press("Enter");
  const name = page.getByLabel("Nombre del tag");
  await expect(name).toBeFocused();
  await name.fill("pronto");
  await name.press("Enter");
  // Ya hay otro con ese nombre: se dice, y lo escrito sigue ahí.
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toHaveValue("pronto");
  await name.fill("para ya");
  await name.press("Enter");
  await expect(page.getByRole("button", { name: "Renombrar el tag para ya" })).toBeFocused();
  await expect(
    page.getByRole("region", { name: "Tags" }).getByRole("listitem").filter({ hasText: "para ya" }),
  ).toBeVisible();
  expect(await violations(page)).toEqual([]);
  expect(await textOutsideCatalog(page)).toEqual([]);
});
