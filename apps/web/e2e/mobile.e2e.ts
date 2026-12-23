// Móvil (DESIGN-SYSTEM §5, PRD O-04): una columna por pantalla, navegación inferior y hojas.
// mobile.touch-targets-min-size: cada control de cada pantalla, a 375 px, mide 44 px o más.
// a11y.axe-pages: esas mismas pantallas a 375, 412 y 768 px, en claro y en oscuro, sin violaciones y sin
// que la página se desplace en horizontal.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { violations } from "./support/axe";
import { expect, test } from "./support/test";
import { overflow, smallTargets } from "./support/touch";

test.use({
  viewport: { width: 375, height: 667 },
  isMobile: true,
  hasTouch: true,
});

/** Un workspace con un tablero, una tarea completa y otra en la papelera. */
async function setUp(page: Page, email: string, key: string) {
  await signUp(page, email);
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");
  await mutate(page, "workspaces.create", { name: "Taller de bolsillo", key });
  const [workspace] = await query<{ workspaceId: string; slug: string }[]>(page, "workspaces.list");
  const { workspaceId, slug } = workspace!;
  const project = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId,
    name: "Reforma",
  });
  const board = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Obra",
  });
  const { boardId } = board;
  const add = (title: string, extra: object = {}) =>
    mutate<{ taskId: string; key: string }>(page, "tasks.create", { boardId, title, ...extra });
  const { people } = await query<{ people: { userId: string }[] }>(page, "people.list", {
    workspaceId,
  });
  const task = await add("Un título largo que ocupa más de una línea en un teléfono estrecho");
  await mutate(page, "tasks.setAssignees", {
    taskId: task.taskId,
    userIds: [people[0]!.userId],
  });
  const { tagId } = await mutate<{ tagId: string }>(page, "tags.create", {
    workspaceId,
    name: "urgente",
  });
  await mutate(page, "tasks.addTag", { taskId: task.taskId, tagId });
  await mutate(page, "tasks.update", {
    taskId: task.taskId,
    changes: {
      priority: "high",
      descriptionMd: "Con [un enlace](https://example.com) y `código`.",
    },
  });
  await add("Hija", { parentId: task.taskId });
  const { checklistId } = await mutate<{ checklistId: string }>(page, "checklists.create", {
    taskId: task.taskId,
    name: "Materiales",
  });
  await mutate(page, "checklists.addItem", { taskId: task.taskId, checklistId, text: "Cemento" });
  const gone = await add("Descartada");
  await mutate(page, "tasks.trash", { taskId: gone.taskId });
  return {
    slug,
    board,
    boardId,
    project,
    task,
    add,
    url: `/w/${slug}/p/${project.slug}/b/${board.slug}`,
  };
}

test("mobile.touch-targets-min-size y a11y.axe-pages a 375, 412 y 768 px", async ({ page }) => {
  test.setTimeout(240_000);
  const { slug, project, task, url } = await setUp(page, "nerea@foco.test", "NER");
  const problems: string[] = [];
  const check = async (where: string, width: number) => {
    await expect(page).toHaveTitle(/./);
    const out = await overflow(page);
    if (out > 0) problems.push(`${where} a ${width} px: la página se sale ${out} px`);
    if (width === 375) {
      for (const small of await smallTargets(page)) problems.push(`${where}: ${small}`);
    }
    // A su alto completo: así ningún control queda a medias bajo la barra inferior al medirlo.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width, height: Math.max(height, 800) });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      for (const found of await violations(page)) {
        problems.push(`${where} a ${width} px (${colorScheme}): ${found}`);
      }
    }
  };
  const button = (name: string | RegExp) => page.getByRole("button", { name }).first();
  const screens: { name: string; path: string; act?: () => Promise<void> }[] = [
    { name: "Mis tareas", path: "/me" },
    {
      name: "proyectos",
      path: "/me",
      act: async () => {
        await button(/proyectos$/i).click();
        await button("Acciones de Reforma").click();
      },
    },
    { name: "proyecto", path: `/w/${slug}/p/${project.slug}` },
    { name: "tablero", path: url },
    {
      name: "tablero con menús y alta",
      path: url,
      act: async () => {
        await button("Nueva tarea en Por hacer").click();
        await button("Acciones de la columna Por hacer").click();
        await button(`Acciones de ${task.key}`).click();
      },
    },
    {
      name: "Mover a",
      path: url,
      act: async () => {
        await button(`Acciones de ${task.key}`).click();
        await button("Mover a…").click();
        await expect(page.getByRole("dialog")).toBeVisible();
      },
    },
    { name: "lista", path: `${url}?vista=lista` },
    {
      name: "panel de la tarea",
      path: url,
      act: async () => {
        await page.getByRole("link", { name: /^Un título largo/ }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
      },
    },
    { name: "tarea", path: `/t/${task.key}` },
    { name: "papelera", path: `/w/${slug}/papelera` },
    { name: "ajustes generales", path: `/w/${slug}/ajustes/general` },
    { name: "personas", path: `/w/${slug}/ajustes/personas` },
    { name: "propiedad", path: `/w/${slug}/ajustes/propiedad` },
    { name: "atajos", path: "/ajustes/atajos" },
    { name: "workspace nuevo", path: "/w/nuevo" },
    { name: "compartido", path: "/compartido" },
  ];
  for (const width of [375, 412, 768]) {
    for (const { name, path, act } of screens) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      await act?.();
      await check(name, width);
    }
  }
  expect(problems).toEqual([]);
});

test("una columna por pantalla, con la siguiente asomando, y navegación inferior", async ({
  page,
}) => {
  const { url, add, project } = await setUp(page, "quim@foco.test", "QUI");
  for (let n = 1; n <= 8; n++) await add(`Tarea ${n}`);
  await page.goto(url);
  const column = (name: string) =>
    page.getByRole("region", { name: `Columna ${name}`, exact: true });
  const left = async (name: string) => (await column(name).boundingBox())!.x;
  const card = (title: string) => page.getByRole("article").filter({ hasText: title });
  const nav = page.getByRole("navigation", { name: "Secciones" });

  await test.step("la siguiente asoma 28 px y al deslizar se ajusta a ella", async () => {
    expect(await left("Por hacer")).toBeCloseTo(16, 0);
    expect(375 - (await left("En progreso"))).toBeCloseTo(28, 0);
    const dot = page.locator("[data-board-view] [data-current]");
    const dots = page.locator("[data-board-view] > [aria-hidden=true] > span");
    await expect(dots).toHaveCount(4);
    await expect(dots.nth(0)).toHaveAttribute("data-current");
    // Un gesto corto, que no llega a la columna: el navegador completa el ajuste.
    await page
      .getByRole("region", { name: "Columnas" })
      .evaluate((element) => element.scrollBy({ left: 220, behavior: "smooth" }));
    await expect.poll(() => left("En progreso")).toBeCloseTo(16, 0);
    await expect(dots.nth(1)).toHaveAttribute("data-current");
    await expect(dot).toHaveCount(1);
    const scrollTo = (x: number) =>
      page
        .getByRole("region", { name: "Columnas" })
        .evaluate((element, left) => element.scrollTo({ left }), x);
    await scrollTo(331 * 3);
    await expect(dots.nth(3)).toHaveAttribute("data-current");
    // Detrás de la última está «Nueva columna», que no es una columna.
    await scrollTo(10_000);
    await expect(dot).toHaveCount(0);
  });

  await test.step("la cabecera de la columna y la navegación no se mueven al bajar", async () => {
    await page.goto(url);
    const heading = page.getByRole("heading", { name: /Por hacer/ });
    const before = (await heading.boundingBox())!.y;
    await column("Por hacer").evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await expect(page.getByRole("heading", { name: "Tarea 8" })).toBeInViewport();
    expect((await heading.boundingBox())!.y).toBeCloseTo(before, 0);
    const bar = (await nav.boundingBox())!;
    expect(bar.y + bar.height).toBeCloseTo(667, 0);
    // La última tarjeta queda entera por encima de la barra.
    const last = (await card("Tarea 8").boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // Con la columna bajada, el menú de la cabecera se abre a la vista.
    await page.getByRole("button", { name: "Acciones de la columna Por hacer" }).tap();
    await expect(page.getByRole("button", { name: "Renombrar" })).toBeInViewport();
  });

  await test.step("en una pantalla baja el tablero cabe entero: solo se desplaza la columna", async () => {
    await page.setViewportSize({ width: 375, height: 400 });
    await page.goto(url);
    await expect(page.locator("[data-board-view] > [aria-hidden=true]")).toBeInViewport({
      ratio: 1,
    });
    const hidden = await page
      .getByRole("main")
      .evaluate((element) => element.scrollHeight - element.clientHeight);
    expect(hidden).toBe(0);
    await column("Por hacer").evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await expect(page.getByRole("button", { name: "Acciones de QUI-11" })).toBeInViewport();
    await page.setViewportSize({ width: 375, height: 667 });
  });

  await test.step("arrastrar al borde trae la columna siguiente y se suelta en ella", async () => {
    await page.goto(url);
    const from = (await card("Un título largo").boundingBox())!;
    const y = from.y + 60;
    await page.mouse.move(from.x + 60, y);
    await page.mouse.down();
    await page.mouse.move(from.x + 90, y, { steps: 3 });
    await page.mouse.move(370, y, { steps: 5 });
    // Quieto en el borde, el tablero avanza solo, sin que el ajuste a columna lo devuelva.
    // Se mira en cada fotograma: con esperas más largas se pasaría de columna.
    await page.waitForFunction(
      (label) =>
        document.querySelector(`[aria-label="${label}"]`)!.getBoundingClientRect().left < 100,
      "Columna En progreso",
      { polling: "raf", timeout: 10_000 },
    );
    await page.mouse.move(250, y);
    await page.mouse.up();
    await expect(column("En progreso").getByRole("article")).toHaveCount(1);
    await expect(column("En progreso").getByRole("article")).toContainText("QUI-1");
    // Al soltar vuelve a ajustarse a una columna.
    await expect.poll(async () => Math.round(await left("En progreso"))).toBe(16);
  });

  await test.step("con muesca y barra del sistema, nada queda debajo de ellas", async () => {
    await page.goto(url);
    const cdp = await page.context().newCDPSession(page);
    const insets = (top: number, bottom: number) =>
      cdp.send("Emulation.setSafeAreaInsetsOverride", {
        insets: { top, bottom, left: 0, right: 0 },
      });
    await insets(40, 34);
    const chip = page.getByRole("button", { name: /^Cambiar de workspace/ });
    await expect.poll(async () => (await chip.boundingBox())!.y).toBeGreaterThanOrEqual(40);
    const link = (await nav.getByRole("link", { name: "Yo" }).boundingBox())!;
    expect(link.y + link.height).toBeCloseTo(667 - 34, 0);
    await card("Tarea 1").getByRole("link").tap();
    const back = page.getByRole("dialog").getByRole("button", { name: "Volver al tablero" });
    expect((await back.boundingBox())!.y).toBeGreaterThanOrEqual(40);
    await insets(0, 0);
    await cdp.detach();
  });

  await test.step("Tablero, Lista y Yo", async () => {
    await page.goto(url);
    await expect(nav.getByRole("link")).toHaveText(["Tablero", "Lista", "Yo"]);
    await expect(nav.getByRole("link", { name: "Tablero" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await nav.getByRole("link", { name: "Lista" }).tap();
    await page.waitForURL("**?vista=lista");
    await expect(nav.getByRole("link", { name: "Lista" })).toHaveAttribute("aria-current", "page");
    // En una página larga la barra está abajo desde el principio, y al llegar al final no lo tapa.
    expect(await page.evaluate(() => document.body.scrollHeight)).toBeGreaterThan(700);
    const top = (await nav.boundingBox())!;
    expect(top.y + top.height).toBeCloseTo(667, 0);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const bar = (await nav.boundingBox())!;
    expect(bar.y + bar.height).toBeCloseTo(667, 0);
    const row = (await page.getByRole("row").last().boundingBox())!;
    expect(row.y + row.height).toBeLessThanOrEqual(bar.y);
    await nav.getByRole("link", { name: "Yo" }).tap();
    await page.waitForURL("**/me");
    await expect(nav.getByRole("link", { name: "Yo" })).toHaveAttribute("aria-current", "page");
    // Fuera de un tablero lleva al último abierto.
    await nav.getByRole("link", { name: "Tablero" }).tap();
    await page.waitForURL(`**${url}`);
  });

  await test.step("«Mover a» es una hoja al pie, y el aviso sale por encima de la barra", async () => {
    await page.getByRole("button", { name: /^Acciones de QUI-1$/ }).tap();
    await page.getByRole("button", { name: "Mover a…" }).tap();
    const sheet = page.getByRole("dialog");
    const box = (await sheet.boundingBox())!;
    expect([box.x, box.width]).toEqual([0, 375]);
    expect(box.y + box.height).toBeCloseTo(667, 0);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await page.getByRole("button", { name: /^Acciones de QUI-1$/ }).tap();
    await page.getByRole("button", { name: "Enviar a la papelera" }).tap();
    const toast = page.locator("output li");
    await expect(toast).toBeVisible();
    const { y, height } = (await toast.boundingBox())!;
    expect(y + height).toBeLessThanOrEqual((await nav.boundingBox())!.y);
  });

  await test.step("un tablero archivado también tiene su lista", async () => {
    await mutate(page, "projects.archive", { projectId: project.projectId });
    await page.goto(url);
    await nav.getByRole("link", { name: "Lista" }).tap();
    await page.waitForURL(`**${url}?vista=lista`);
  });
});
