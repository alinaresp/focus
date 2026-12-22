// Vista de tablero (FLUJO §7, DESIGN-SYSTEM §6): columnas con contador y alta rápida, tarjetas con
// sus metadatos y gestión de columnas. xss.title-rendered-as-text: un título, un nombre de proyecto
// o de columna con HTML se ve como texto. adv.unicode.titles: un título de derecha a izquierda se
// muestra aislado y no invierte la interfaz.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

const XSS = `<img src=x onerror="window.__xss=1">`;
const RTL = "مرحبا بالعالم 42";

async function setUp(page: Page) {
  await signUp(page, "fabio@foco.test");
  await page.goto(await linkFromMailbox(page, "fabio@foco.test", "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");
  await page.getByLabel("Nombre").fill("Taller Fabio");
  await expect(page.getByRole("status").filter({ hasText: "/w/" })).toBeVisible();
  await page.getByRole("button", { name: "Crear workspace" }).click();
  await page.waitForURL("**/ajustes/personas?nuevo=1");
  const [workspace] = await query<{ workspaceId: string; slug: string }[]>(page, "workspaces.list");
  const project = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId: workspace!.workspaceId,
    name: XSS,
  });
  const board = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Sprint",
  });
  return { workspace: workspace!, project, board };
}

test("tablero: alta rápida, tarjetas, columnas, XSS como texto y títulos aislados", async ({
  page,
}) => {
  const { workspace, project, board } = await setUp(page);
  // Una tarea con todos los metadatos y un asignado, por la API.
  const created = await mutate<{ taskId: string }>(page, "tasks.create", {
    boardId: board.boardId,
    title: "Con metadatos",
    priority: "high",
    dueDate: "2020-01-15",
  });
  const members = await query<{ people: { userId: string }[] }>(page, "people.list", {
    workspaceId: workspace.workspaceId,
  });
  await mutate(page, "tasks.setAssignees", {
    taskId: created.taskId,
    userIds: [members.people[0]!.userId],
  });
  await page.goto(`/w/${workspace.slug}/p/${project.slug}/b/${board.slug}`);

  const columns = page.getByRole("region", { name: "Columnas del tablero" });
  const todo = columns.getByRole("region", { name: /Por hacer/ });
  await expect(todo.getByRole("heading", { name: "Con metadatos" })).toBeVisible();
  const card = todo.getByRole("article").filter({ hasText: "Con metadatos" });
  await expect(card.getByText("Vencida")).toBeVisible();
  await expect(card.getByText("Alta")).toBeVisible();
  await expect(card.getByRole("list", { name: "Asignados" }).getByRole("listitem")).toHaveCount(1);

  // Alta rápida: Enter crea y el campo queda listo para la siguiente.
  await todo.getByRole("button", { name: "Nueva tarea en Por hacer" }).click();
  const title = page.getByLabel("Título de la tarea");
  await expect(title).toBeFocused();
  await title.fill(XSS);
  await title.press("Enter");
  await expect(todo.getByRole("heading", { name: XSS })).toBeVisible();
  await expect(title).toHaveValue("");
  await title.fill(RTL);
  await title.press("Enter");
  await expect(todo.getByRole("heading", { name: RTL })).toBeVisible();
  await title.fill("   ");
  await title.press("Enter");
  await expect(page.getByText("Escribe un título de 1 a 200 caracteres.")).toBeVisible();
  await title.press("Escape");
  await expect(title).toHaveCount(0);
  await expect(todo.getByText("Tareas en la columna: 3")).toBeAttached();

  // xss.title-rendered-as-text: ningún <img> inyectado, ni en la tarjeta ni en la barra lateral.
  await expect(page.locator("main img[src='x'], nav img[src='x']")).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Navegación principal" }).getByRole("link", { name: XSS }),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();

  // adv.unicode.titles: el título va aislado y la página sigue de izquierda a derecha.
  const rtl = todo.getByRole("heading", { name: RTL });
  expect(await rtl.evaluate((e) => getComputedStyle(e).unicodeBidi)).toBe("isolate");
  expect(await rtl.getAttribute("dir")).toBe("auto");
  expect(await page.evaluate(() => getComputedStyle(document.body).direction)).toBe("ltr");

  // Columnas: crear, renombrar, mover y borrar llevando sus tareas a otra.
  await columns.getByRole("button", { name: "Nueva columna" }).click();
  await page.getByLabel("Nombre de la columna").fill("Revisión");
  await page.getByLabel("Categoría").selectOption("active");
  await page.getByRole("button", { name: "Crear", exact: true }).click();
  const review = columns.getByRole("region", { name: /Revisión/ });
  await expect(review).toBeVisible();
  await review.getByRole("button", { name: "Acciones de la columna Revisión" }).click();
  await review.getByRole("button", { name: "Mover a la izquierda" }).click();
  await expect(columns.getByRole("heading", { level: 2 }).nth(3)).toContainText("Revisión");
  await review.getByRole("button", { name: "Acciones de la columna Revisión" }).click();
  await review.getByRole("button", { name: "Renombrar" }).click();
  await page.getByLabel("Nombre de la columna").fill(XSS);
  await page.getByRole("button", { name: "Guardar" }).click();
  const renamed = columns.getByRole("region", { name: new RegExp("<img") });
  await expect(renamed.getByRole("heading", { level: 2 })).toContainText(XSS);
  await todo.getByRole("button", { name: "Acciones de la columna Por hacer" }).click();
  await todo.getByRole("button", { name: "Borrar" }).click();
  await page.getByLabel("Sus tareas pasan a").selectOption({ label: "En progreso" });
  await todo.getByRole("button", { name: "Borrar" }).click();
  await expect(todo).toHaveCount(0);
  const progress = columns.getByRole("region", { name: /En progreso/ });
  await expect(progress.getByRole("heading", { name: "Con metadatos" })).toBeVisible();
  await expect(progress.getByText("Tareas en la columna: 3")).toBeAttached();
  expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
  expect(await textOutsideCatalog(page)).toEqual([]);
});
