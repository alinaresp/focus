// Vista de lista (FLUJO §7): tabla virtualizada, filtros y orden en la URL, y vuelta a la misma vista
// al cerrar una tarea. adv.url-filters-tampering: una URL manipulada se ignora valor a valor, no
// filtra por recursos ajenos ni rompe la página.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { violations } from "./support/axe";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

async function boardIn(page: Page, name: string, key: string) {
  await mutate(page, "workspaces.create", { name, key });
  const mine = await query<{ workspaceId: string; key: string; slug: string }[]>(
    page,
    "workspaces.list",
  );
  const { workspaceId, slug } = mine.find((other) => other.key === key)!;
  const project = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId,
    name: "Casa",
  });
  const board = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Reforma",
  });
  const me = await query<{ people: { userId: string; name: string }[] }>(page, "people.list", {
    workspaceId,
  });
  return {
    workspaceId,
    boardId: board.boardId,
    me: me.people[0]!,
    url: `/w/${slug}/p/${project.slug}/b/${board.slug}`,
  };
}

async function confirmed(page: Page, email: string) {
  await signUp(page, email);
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");
}

const task = (page: Page, boardId: string, title: string, more: object = {}) =>
  mutate<{ taskId: string; key: string }>(page, "tasks.create", { boardId, title, ...more });

const table = (page: Page) => page.getByRole("table", { name: "Lista de tareas" });
const titles = (page: Page) => table(page).locator("tbody a").allInnerTexts();

test("lista: filtros y orden en la URL, filas virtualizadas y vuelta desde la tarea", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await confirmed(page, "lola@foco.test");
  const { boardId, url, me, workspaceId } = await boardIn(page, "Lista", "LIS");
  const urgent = await task(page, boardId, "Llamar al gas", {
    priority: "urgent",
    dueDate: "2020-01-15",
  });
  await task(page, boardId, "Zócalo", { priority: "high" });
  await task(page, boardId, "Armario", { priority: "low" });
  await mutate(page, "tasks.create", { boardId, title: "Pieza", parentId: urgent.taskId });
  await mutate(page, "tasks.setAssignees", { taskId: urgent.taskId, userIds: [me.userId] });
  const tag = await mutate<{ tagId: string }>(page, "tags.create", { workspaceId, name: "obra" });
  await mutate(page, "tasks.addTag", { taskId: urgent.taskId, tagId: tag.tagId });

  await page.goto(url);
  await page.getByRole("link", { name: "Lista", exact: true }).click();
  await page.waitForURL("**?vista=lista");
  await expect(page.getByText("Tareas: 3")).toBeVisible();
  await expect.poll(() => titles(page)).toEqual(["Llamar al gas", "Zócalo", "Armario"]);

  // Orden por la cabecera, anunciado y en la URL.
  await table(page).getByRole("button", { name: "Título" }).click();
  await expect.poll(() => titles(page)).toEqual(["Armario", "Llamar al gas", "Zócalo"]);
  await expect(page).toHaveURL(/orden=titulo/);
  await expect(table(page).getByRole("columnheader", { name: "Título" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await table(page).getByRole("button", { name: "Título" }).click();
  await expect.poll(() => titles(page)).toEqual(["Zócalo", "Llamar al gas", "Armario"]);

  // Filtros con el ratón; la URL basta para verlo igual al recargar.
  await page.getByRole("button", { name: "Prioridad", exact: true }).first().click();
  await page.getByRole("checkbox", { name: "Urgente" }).check();
  await page.getByRole("checkbox", { name: "Alta" }).check();
  await expect(page.getByText("Tareas: 2")).toBeVisible();
  await expect.poll(() => titles(page)).toEqual(["Zócalo", "Llamar al gas"]);
  await expect(page).toHaveURL(/prioridad=urgente,alta/);
  await page.reload();
  await expect.poll(() => titles(page)).toEqual(["Zócalo", "Llamar al gas"]);
  await expect(page.getByRole("button", { name: "Prioridad (2)" })).toBeVisible();
  await page.getByRole("button", { name: "Asignado", exact: true }).click();
  await page.getByRole("checkbox", { name: me.name }).check();
  await page.getByRole("button", { name: "Tags", exact: true }).click();
  await page.getByRole("checkbox", { name: "obra" }).check();
  await expect.poll(() => titles(page)).toEqual(["Llamar al gas"]);
  expect(await textOutsideCatalog(page)).toEqual([]);
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
    expect(await violations(page), colorScheme).toEqual([]);
  }

  // La tarea se abre encima: la lista conserva sus filtros, y al cerrar se vuelve a la misma URL.
  const filtered = page.url();
  await table(page).getByRole("link", { name: "Llamar al gas" }).click();
  await expect(page.getByRole("dialog", { name: `Tarea ${urgent.key}` })).toBeVisible();
  expect(await titles(page)).toEqual(["Llamar al gas"]);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(filtered);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const link = table(page).getByRole("link", { name: "Llamar al gas" });
  await expect(link).toBeFocused();

  // `M` mueve sin salir de la lista; el foco queda en la fila.
  await page.keyboard.press("m");
  const dialog = page.getByRole("dialog", { name: `Mover ${urgent.key}` });
  await dialog.getByRole("radio", { name: "Hecho" }).check();
  await dialog.getByRole("button", { name: "Mover" }).click();
  await expect(table(page).getByText("Hecho").filter({ visible: true })).toBeVisible();
  await expect(table(page).getByRole("button", { name: `Mover ${urgent.key}` })).toBeFocused();

  await page.getByRole("button", { name: "Quitar filtros" }).click();
  await expect(page.getByText("Tareas: 3")).toBeVisible();
  await page.getByRole("checkbox", { name: "Incluir subtareas" }).check();
  await expect(page.getByText("Tareas: 4")).toBeVisible();
  // Una subtarea cambia de columna, sin elegir posición: su sitio es dentro de su padre.
  await table(page)
    .getByRole("row")
    .filter({ hasText: "Pieza" })
    .getByRole("button", { name: /^Mover/ })
    .click();
  const moveSubtask = page.getByRole("dialog", { name: /^Mover/ });
  await expect(moveSubtask.getByText("Posición")).toHaveCount(0);
  await moveSubtask.getByRole("radio", { name: "Hecho" }).check();
  await moveSubtask.getByRole("button", { name: "Mover" }).click();
  await expect(
    table(page)
      .getByRole("row")
      .filter({ hasText: "Pieza" })
      .getByText("Hecho")
      .filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole("checkbox", { name: "Incluir subtareas" }).uncheck();

  // Una tarea que al moverse deja de cumplir el filtro se va, y el foco pasa a la fila siguiente.
  await page.goto(`${url}?vista=lista&categoria=sin-empezar&orden=titulo`);
  await expect.poll(() => titles(page)).toEqual(["Armario", "Zócalo"]);
  for (const [title, next] of [
    ["Armario", /^Mover LIS/],
    ["Zócalo", "Quitar filtros"],
  ] as const) {
    await table(page).getByRole("link", { name: title }).focus();
    await page.keyboard.press("m");
    const moving = page.getByRole("dialog", { name: /^Mover/ });
    await moving.getByRole("radio", { name: "Hecho" }).check();
    await moving.getByRole("button", { name: "Mover" }).click();
    await expect(page.getByRole("link", { name: title })).toHaveCount(0);
    await expect(page.getByRole("button", { name: next })).toBeFocused();
  }

  // Con muchas tareas solo están en la página las filas a la vista, con su número de fila.
  for (let from = 0; from < 150; from += 10) {
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        task(page, boardId, `Tarea ${String(from + i).padStart(3, "0")}`),
      ),
    );
  }
  await page.goto(`${url}?vista=lista&orden=titulo`);
  await expect(table(page)).toHaveAttribute("aria-rowcount", "154");
  const rows = table(page).locator("tbody tr[data-task-id]");
  expect(await rows.count()).toBeLessThan(60);
  const first = table(page).getByRole("link", { name: "Armario" });
  await first.focus();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(table(page).getByRole("link", { name: "Zócalo" })).toBeInViewport();
  await expect(rows.last()).toHaveAttribute("aria-rowindex", "154");
  expect(await rows.count()).toBeLessThan(60);
  // La fila con el foco sigue ahí aunque no se vea.
  await expect(first).toBeFocused();

  // En móvil, los metadatos van bajo el título y la página no se desplaza a lo ancho.
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto(`${url}?vista=lista&orden=prioridad&sentido=desc`);
  await expect(table(page).getByText("Urgente").filter({ visible: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  expect(await violations(page)).toEqual([]);
});

test("adv.url-filters-tampering: lo inválido se ignora y nada ajeno filtra", async ({ page }) => {
  test.setTimeout(60_000);
  await confirmed(page, "mateo@foco.test");
  const other = await boardIn(page, "Ajeno", "AJE");
  const foreign = await mutate<{ tagId: string }>(page, "tags.create", {
    workspaceId: other.workspaceId,
    name: "secreto-ajeno",
  });
  const { boardId, url, workspaceId } = await boardIn(page, "Propio", "PRO");
  await task(page, boardId, "Uno", { priority: "high" });
  await task(page, boardId, "Dos");

  const many = Array.from({ length: 270 }, () => crypto.randomUUID()).join(",");
  expect(many.length).toBeGreaterThan(9_900);
  for (const search of [
    `tag=${foreign.tagId}`,
    `asignado=${crypto.randomUUID()},no-es-un-uuid`,
    "prioridad=constructor&orden=__proto__&sentido=arriba&vence=1&categoria=%00&subtareas=quizas",
    "prioridad[]=alta&orden[$ne]=titulo",
    "prioridad=%E0%A4%A&asignado=%27%20OR%201%3D1--",
    `asignado=${many}`,
  ]) {
    const response = await page.goto(`${url}?vista=lista&${search}`);
    expect(response?.status(), search.slice(0, 80)).toBe(200);
    await expect(page.getByText("Tareas: 2"), search.slice(0, 80)).toBeVisible();
    await expect(page.getByRole("button", { name: "Quitar filtros" })).toHaveCount(0);
    await expect(page.getByText("secreto-ajeno")).toHaveCount(0);
  }
  // Con el máximo de tags elegidos no se puede marcar otro, y se dice por qué.
  const tags: string[] = [];
  for (let i = 0; i < 51; i += 1) {
    const name = `t${i}`;
    tags.push((await mutate<{ tagId: string }>(page, "tags.create", { workspaceId, name })).tagId);
  }
  await page.goto(`${url}?vista=lista&tag=${tags.join(",")}`);
  await page.getByRole("button", { name: "Tags (50)" }).click();
  await expect(page.getByText("Se pueden elegir hasta 50 a la vez.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "t50", exact: true })).toBeDisabled();
  await page.getByRole("checkbox", { name: "t0", exact: true }).uncheck();
  await expect(page.getByRole("checkbox", { name: "t50", exact: true })).toBeEnabled();

  // Lo bueno de una URL a medias sigue valiendo.
  await page.goto(`${url}?vista=lista&prioridad=alta,peor&tag=${foreign.tagId}`);
  await expect(page.getByText("Tareas: 1")).toBeVisible();
  // Una vista que no existe es el tablero.
  await page.goto(`${url}?vista=gantt&vista=lista`);
  await expect(page.getByRole("region", { name: "Columnas del tablero" })).toBeVisible();
});
