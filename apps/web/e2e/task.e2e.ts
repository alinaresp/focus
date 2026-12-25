// La tarea (FLUJO §9): panel sobre el tablero, página propia por enlace, edición de cada campo y
// Markdown sin ejecutar nada (xss.markdown-fixtures). can.resource-workspace-not-active: una tarea de
// otro workspace se abre y se cambia si hay membresía, y lo hace activo; sin ella, la 404 normal.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { violations } from "./support/axe";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

interface Task {
  taskId: string;
  key: string;
}

async function confirmed(page: Page, email: string) {
  await signUp(page, email);
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");
}

async function workspaceWithBoard(page: Page, name: string, key: string) {
  await mutate(page, "workspaces.create", { name, key });
  const mine = await query<{ workspaceId: string; key: string; slug: string }[]>(
    page,
    "workspaces.list",
  );
  const workspace = mine.find((other) => other.key === key)!;
  const project = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId: workspace.workspaceId,
    name: "Casa",
  });
  const board = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Reforma",
  });
  return {
    ...workspace,
    boardId: board.boardId,
    url: `/w/${workspace.slug}/p/${project.slug}/b/${board.slug}`,
  };
}

/** a11y.axe-pages: la pantalla tal como está, en claro y en oscuro (el tema sigue al sistema). */
async function checkAxe(page: Page, where: string) {
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
    expect(await violations(page), `${where} (${colorScheme})`).toEqual([]);
  }
}

const PAYLOAD = [
  "# Plan",
  "<script>window.__xss = 1</script>",
  '<img src=x onerror="window.__xss = 2">',
  "[malo](javascript:window.__xss=3)",
  "![pixel](https://evil.test/pixel.png)",
  "![svg](data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIi8+)",
  "**bien** y [sitio](https://a.test)",
].join("\n\n");

test("la tarea se abre como panel y como página, y se edita entera", async ({ page }) => {
  // Recorre todos los campos y pasa axe ocho veces.
  test.setTimeout(90_000);
  await confirmed(page, "jara@foco.test");
  const work = await workspaceWithBoard(page, "Taller Jara", "TJA");
  const task = await mutate<Task>(page, "tasks.create", {
    boardId: work.boardId,
    title: "Pintar",
  });
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));

  // Desde el tablero, un panel: la URL es la de la tarea y el tablero sigue detrás.
  await page.goto(work.url);
  const card = page.getByRole("link", { name: "Pintar", exact: true });
  await card.click();
  await page.waitForURL(`**/t/${task.key}`);
  const panel = page.getByRole("dialog", { name: `Tarea ${task.key}` });
  await expect(panel.getByRole("heading", { level: 2, name: "Pintar" })).toBeVisible();
  await expect(page.locator(`[data-task-id]`)).toHaveCount(1);
  expect(await textOutsideCatalog(page)).toEqual([]);
  await checkAxe(page, "panel");

  // Título: vacío no vale; Escape cancela solo ese formulario, también desde sus botones.
  await panel.getByRole("button", { name: "Editar el título" }).click();
  await panel.getByLabel("Título", { exact: true }).fill("   ");
  await panel.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(panel.getByText("Escribe un texto de 1 a 200 caracteres.")).toBeVisible();
  await expect(panel.getByLabel("Título", { exact: true })).toBeFocused();
  await panel.getByRole("button", { name: "Cancelar" }).focus();
  await page.keyboard.press("Escape");
  await expect(panel.getByRole("heading", { level: 2, name: "Pintar" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Editar el título" })).toBeFocused();
  await page.keyboard.press("Enter");
  await panel.getByLabel("Título", { exact: true }).fill("Pintar el salón");
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("heading", { level: 2, name: "Pintar el salón" })).toBeVisible();

  // Columna, prioridad y asignados se guardan al elegirlos.
  await panel.getByLabel("Columna").selectOption({ label: "En progreso" });
  await panel.getByLabel("Prioridad").selectOption({ label: "Alta" });
  await panel.getByRole("button", { name: "Cambiar asignados" }).click();
  await panel.getByRole("checkbox", { name: /jara/ }).check();
  await expect(panel.getByText("Nadie asignado")).toHaveCount(0);

  // Fechas: la hora es opcional; un inicio posterior al vencimiento no se guarda ni se pierde.
  await panel.getByLabel("Inicio", { exact: true }).fill("2036-12-30");
  await panel.getByLabel("Vencimiento", { exact: true }).fill("2036-12-24");
  await panel.getByRole("button", { name: "Guardar fechas y estimación" }).click();
  await expect(panel.getByText("El inicio no puede ir después del vencimiento.")).toBeVisible();
  await expect(panel.getByLabel("Inicio", { exact: true })).toHaveValue("2036-12-30");
  await panel.getByLabel("Inicio", { exact: true }).fill("2036-12-23");
  await panel.getByRole("button", { name: "Añadir hora de vencimiento" }).click();
  await panel.getByLabel("Hora de vencimiento", { exact: true }).fill("18:30");
  await panel.getByLabel("Estimación (minutos)").fill("90");
  await panel.getByRole("button", { name: "Guardar fechas y estimación" }).click();
  await expect(panel.getByText("Fechas y estimación guardadas.")).toBeVisible();

  // Un tag nuevo se crea y se pone.
  await panel.getByRole("button", { name: "Cambiar tags" }).click();
  await panel.getByRole("button", { name: "Nuevo tag" }).click();
  await panel.getByLabel("Nombre del tag").fill("obra");
  await panel.getByRole("button", { name: "Crear", exact: true }).click();
  await expect(panel.getByRole("checkbox", { name: "obra" })).toBeChecked();

  // Descripción: la vista previa y lo guardado pasan por el mismo saneado.
  await panel.getByRole("button", { name: "Editar la descripción" }).click();
  const area = panel.getByLabel("Texto de la descripción, en Markdown");
  await area.fill(PAYLOAD);
  // Con algo sin guardar, ni Escape ni «Volver» lo tiran.
  await page.keyboard.press("Escape");
  await expect(area).toHaveValue(PAYLOAD);
  await panel.getByRole("button", { name: "Volver al tablero" }).click();
  await expect(panel.getByRole("alert")).toContainText("Hay cambios sin guardar");
  await checkAxe(page, "panel con formularios y cambios sin guardar");
  await panel.getByRole("button", { name: "Seguir editando" }).click();
  await panel.getByRole("button", { name: "Vista previa" }).click();
  await expect(panel.getByRole("heading", { level: 3, name: "Plan" })).toBeVisible();
  await panel.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(area).toHaveCount(0);

  // Checklist: crear, añadir, marcar y borrar.
  await panel.getByRole("button", { name: "Nueva checklist" }).click();
  await panel.getByLabel("Nombre de la checklist").fill("Material");
  await page.keyboard.press("Enter");
  await panel.getByRole("button", { name: "Añadir ítem a Material" }).click();
  for (const text of ["Rodillo", "Cinta"]) {
    await panel.getByLabel("Texto del ítem").fill(text);
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("checkbox", { name: text })).toBeVisible();
    await expect(panel.getByLabel("Texto del ítem")).toHaveValue("");
  }
  await panel.getByRole("checkbox", { name: "Rodillo" }).check();
  await expect(panel.getByText("1 de 2")).toBeVisible();
  // Un ítem que otra persona añade justo mientras se borra la lista no se va con ella, aunque a la vez
  // quite otro y haya los mismos.
  await page.route(
    /checklists\.delete\b/,
    async (route) => {
      const { 0: sent } = route.request().postDataJSON() as {
        0: { taskId: string; checklistId: string; seenItems: string[] };
      };
      const { taskId, checklistId, seenItems } = sent;
      await mutate(page, "checklists.addItem", { taskId, checklistId, text: "Brocha" });
      await mutate(page, "checklists.deleteItem", { taskId, itemId: seenItems[1]! });
      await route.continue();
    },
    { times: 1 },
  );
  await panel.getByRole("button", { name: "Borrar la checklist Material" }).click();
  await panel.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("La checklist tiene ítems nuevos");
  await panel.getByRole("button", { name: "Entendido" }).click();
  await expect(panel.getByRole("checkbox", { name: "Cinta" })).toHaveCount(0);
  await expect(panel.getByText("1 de 2")).toBeVisible();
  await panel.getByRole("button", { name: "Borrar «Brocha»" }).click();
  await expect(panel.getByText("1 de 1")).toBeVisible();

  // Subtarea: en la primera columna; al abrirla no ofrece otra y enlaza a su padre.
  await panel.getByRole("button", { name: "Subtarea", exact: true }).click();
  await panel.getByLabel("Título de la subtarea").fill("Lijar");
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("listitem").filter({ hasText: "Lijar" })).toContainText("Por hacer");
  expect(await textOutsideCatalog(page)).toEqual([]);
  await checkAxe(page, "panel lleno");
  // Seguir un enlace o volver atrás con una fecha sin guardar también pregunta.
  await panel.getByLabel("Inicio", { exact: true }).fill("2036-12-20");
  await panel.getByRole("link", { name: "Lijar" }).click();
  await expect(panel.getByRole("button", { name: "Seguir editando" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.evaluate(() => window.history.back());
  await expect(panel.getByRole("button", { name: "Descartar y salir" })).toBeVisible();
  await panel.getByRole("button", { name: "Seguir editando" }).click();
  expect(new URL(page.url()).pathname).toBe(`/t/${task.key}`);
  await expect(panel.getByLabel("Inicio", { exact: true })).toHaveValue("2036-12-20");
  await panel.getByRole("link", { name: "Lijar" }).click();
  await panel.getByRole("button", { name: "Descartar y salir" }).click();
  const child = page.getByRole("dialog");
  await expect(child.getByRole("heading", { level: 2, name: "Lijar" })).toBeVisible();
  await expect(child.getByRole("button", { name: "Subtarea", exact: true })).toHaveCount(0);
  await child.getByRole("link", { name: "Pintar el salón" }).click();
  await expect(panel.getByRole("heading", { level: 2, name: "Pintar el salón" })).toBeVisible();

  // Escape cierra: vuelve la URL del tablero, ya con los cambios, y el foco a la tarjeta.
  await page.keyboard.press("Escape");
  await page.waitForURL(`**${work.url}`);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const moved = page
    .getByRole("region", { name: "Columna En progreso", exact: true })
    .getByRole("link", { name: "Pintar el salón" });
  await expect(moved).toBeFocused();
  await expect(page.getByRole("article").filter({ hasText: "Pintar el salón" })).toContainText(
    "Alta",
  );
  await expect(page.getByRole("article").filter({ hasText: "Pintar el salón" })).toContainText(
    /24 dic · 18:30(?!:)/,
  );

  // «Atrás» no vuelve a abrir un panel cerrado, aunque se pasara por varias tareas.
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goForward();
  await moved.focus();

  // E abre la tarea desde el teclado; al recargar, es la página completa con todo guardado.
  await page.keyboard.press("e");
  await expect(panel).toBeVisible();
  await page.reload();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Pintar el salón" })).toBeVisible();
  await expect(page).toHaveTitle(new RegExp(`Tarea ${task.key}: Pintar el salón`));
  await expect(page.getByLabel("Vencimiento", { exact: true })).toHaveValue("2036-12-24");
  await expect(page.getByLabel("Hora de vencimiento", { exact: true })).toHaveValue("18:30");
  await expect(page.getByLabel("Estimación (minutos)")).toHaveValue("90");
  await expect(page.getByRole("checkbox", { name: "Rodillo" })).toBeChecked();
  await expect(page.getByRole("navigation", { name: "Ruta" })).toContainText("Reforma");
  expect(await textOutsideCatalog(page)).toEqual([]);
  await checkAxe(page, "página");

  // xss.markdown-fixtures: nada se ejecuta ni se carga de fuera.
  expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
  await expect(page.locator(".markdown img, .markdown script, .markdown svg")).toHaveCount(0);
  await expect(page.locator('a[href^="javascript:"], a[href^="data:"]')).toHaveCount(0);
  expect(requests.filter((url) => url.includes("evil.test"))).toEqual([]);

  // En móvil la página no se desborda.
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("un cambio rechazado se deshace sin tocar el siguiente; guardar fechas no pisa las ajenas", async ({
  page,
}) => {
  await confirmed(page, "tilda@foco.test");
  const work = await workspaceWithBoard(page, "Taller Tilda", "TTI");
  const task = await mutate<Task>(page, "tasks.create", { boardId: work.boardId, title: "Cola" });
  const { taskId } = task;
  for (const name of ["rojo", "azul"]) {
    await mutate(page, "tags.create", { workspaceId: work.workspaceId, name });
  }
  await page.goto(`/t/${task.key}`);

  // El servidor rechaza la asignación con otro cambio ya en cola; ese otro sí se guarda.
  let reject = () => {};
  const held = new Promise<void>((resolve) => (reject = resolve));
  await page.route("**/api/trpc/tasks.setAssignees**", async (route) => {
    await held;
    await route.abort();
  });
  await page.getByRole("button", { name: "Cambiar asignados" }).click();
  await page.getByRole("button", { name: "Cambiar tags" }).click();
  const person = page.getByRole("checkbox", { name: /tilda/ });
  await person.check();
  await page.getByRole("checkbox", { name: "rojo" }).check();
  await expect(person).toBeChecked();
  reject();
  await expect(page.getByText("No se ha podido guardar. Inténtalo otra vez.")).toBeVisible();
  await expect(person).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "rojo" })).toBeChecked();
  await page.unroute("**/api/trpc/tasks.setAssignees**");
  await page.getByRole("button", { name: "Entendido" }).click();

  // Otra sesión fija el vencimiento mientras aquí se escribe la estimación.
  // Un vencimiento tocado y devuelto a como estaba no cuenta como cambio.
  await page.getByLabel("Vencimiento", { exact: true }).fill("2027-02-01");
  await page.getByLabel("Vencimiento", { exact: true }).fill("");
  await page.getByLabel("Estimación (minutos)").fill("45");
  await mutate(page, "tasks.update", { taskId, changes: { dueDate: "2027-01-15" } });
  await page.getByRole("button", { name: "Guardar fechas y estimación" }).click();
  await expect(page.getByText("Fechas y estimación guardadas.")).toBeVisible();
  await expect(page.getByLabel("Vencimiento", { exact: true })).toHaveValue("2027-01-15");
  const saved = await query<{
    dueDate: string;
    estimateMinutes: number;
    assignees: unknown[];
    tags: { name: string }[];
  }>(page, "tasks.get", { taskId });
  expect(saved).toMatchObject({ dueDate: "2027-01-15", estimateMinutes: 45, assignees: [] });
  expect(saved.tags.map((tag) => tag.name)).toEqual(["rojo"]);

  // En la página, la barra lateral también pregunta antes de perder lo escrito.
  await page.getByLabel("Estimación (minutos)").fill("60");
  await page.getByRole("link", { name: "Mis tareas" }).click();
  await page.getByRole("button", { name: "Descartar y salir" }).click();
  await page.waitForURL("**/me?w=*");
});

test("can.resource-workspace-not-active: tarea de otro workspace, con y sin membresía", async ({
  page,
  browser,
}) => {
  await confirmed(page, "omar@foco.test");
  const other = await workspaceWithBoard(page, "Otro Omar", "OTR");
  const task = await mutate<Task>(page, "tasks.create", { boardId: other.boardId, title: "Lejos" });
  const active = await workspaceWithBoard(page, "Foco Omar", "FOM");
  await mutate(page, "session.setActive", { workspaceId: active.workspaceId });
  await page.goto("/me");
  await expect(page.getByRole("main")).toContainText("Foco Omar");

  // Con el otro activo, la tarea se abre por su enlace (también en minúsculas) y se cambia.
  await page.goto(`/t/${task.key.toLowerCase()}`);
  await expect(page.getByRole("heading", { level: 1, name: "Lejos" })).toBeVisible();
  await page.getByLabel("Prioridad").selectOption({ label: "Urgente" });
  await expect
    .poll(
      async () =>
        (await query<{ priority: string }>(page, "tasks.get", { taskId: task.taskId })).priority,
    )
    .toBe("urgent");
  // Y su workspace pasa a ser el activo.
  await page.getByRole("link", { name: "Mis tareas" }).click();
  await page.waitForURL("**/me?w=*");
  await expect(page.getByRole("main")).toContainText("Otro Omar");

  // Sin membresía: la misma 404 que una clave inexistente, mal formada o larguísima.
  const stranger = await browser.newContext();
  const visitor = await stranger.newPage();
  await visitor.goto(`/t/${task.key}`);
  await visitor.waitForURL("**/entrar?volver=**");
  await confirmed(visitor, "nadia@foco.test");
  const bodies: string[] = [];
  for (const ref of [task.key, "OTR-9999", "..%2FOTR-1", "x".repeat(200)]) {
    const response = await visitor.goto(`/t/${ref}`);
    expect(response?.status(), ref).toBe(404);
    bodies.push(await visitor.getByRole("main").innerText());
  }
  expect(new Set(bodies).size).toBe(1);
  await stranger.close();
});
