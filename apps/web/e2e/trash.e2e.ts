// Transferir y papelera en la web (FLUJO §10 y §11). Desde el tablero, la lista, Mis tareas y la
// tarea abierta; «Deshacer» la devuelve a su sitio y `/t/<clave>` de una tarea en la papelera lo dice
// y ofrece «Restaurar». trash.hidden-everywhere: fuera de ahí no sale en ninguna vista.
// escalation.guest-view-cannot-trash-or-transfer: un guest con `view` no ve los controles, y la
// llamada directa se rechaza sin cambiar nada.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { violations } from "./support/axe";
import { openBoard } from "./support/board";
import { WEB_URL } from "./support/env";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

async function confirmed(page: Page, email: string, timezone?: string) {
  await signUp(page, email, timezone);
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
}

const column = (page: Page, name: string) =>
  page.getByRole("region", { name: `Columna ${name}`, exact: true });
const titlesIn = (page: Page, name: string) =>
  column(page, name).getByRole("heading", { level: 3 });

test("transferir y enviar a la papelera, y lo que un guest con view no puede", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await confirmed(page, "simon@foco.test");
  await page.waitForURL("**/w/nuevo");
  await mutate(page, "workspaces.create", { name: "Mudanza", key: "MUD" });
  const [workspace] = await query<{ workspaceId: string; slug: string }[]>(page, "workspaces.list");
  const { workspaceId, slug } = workspace!;
  const project = (name: string) =>
    mutate<{ projectId: string; slug: string }>(page, "projects.create", { workspaceId, name });
  const casa = await project("Casa");
  const taller = await project("Taller");
  const board = (projectId: string, name: string) =>
    mutate<{ boardId: string; slug: string }>(page, "boards.create", { projectId, name });
  const salon = await board(casa.projectId, "Salón");
  const cocina = await board(casa.projectId, "Cocina");
  const banco = await board(taller.projectId, "Banco");
  const urlOf = (inProject: { slug: string }, own: { slug: string }) =>
    `/w/${slug}/p/${inProject.slug}/b/${own.slug}`;
  const url = urlOf(casa, salon);

  // «Banco» se queda solo con una columna cerrada: no tiene la categoría de ninguna tarea.
  const bench = await query<{ columns: { id: string; category: string }[] }>(page, "tasks.list", {
    boardId: banco.boardId,
  });
  const closed = bench.columns.find((other) => other.category === "closed")!;
  for (const other of bench.columns) {
    if (other !== closed) {
      await mutate(page, "columns.delete", { columnId: other.id, targetColumnId: closed.id });
    }
  }

  const tasks: Record<string, { taskId: string; key: string }> = {};
  for (const title of ["Uno", "Dos", "Tres", "Cuatro"]) {
    tasks[title] = await mutate(page, "tasks.create", { boardId: salon.boardId, title });
  }
  const { userId } = (
    await query<{ people: { userId: string }[] }>(page, "people.list", { workspaceId })
  ).people[0]!;
  await mutate(page, "tasks.setAssignees", { taskId: tasks.Dos!.taskId, userIds: [userId] });
  await mutate(page, "tasks.create", {
    boardId: salon.boardId,
    title: "Hija",
    parentId: tasks.Dos!.taskId,
  });
  const button = (title: string) =>
    page.getByRole("button", { name: `Acciones de ${tasks[title]!.key}`, exact: true });
  const undo = page.getByRole("button", { name: "Deshacer" });
  const order = await (async () => {
    await page.goto(url);
    await expect(titlesIn(page, "Por hacer")).toHaveCount(4);
    return titlesIn(page, "Por hacer").allTextContents();
  })();

  await test.step("Supr en el tablero, con su «Deshacer»", async () => {
    await button("Dos").focus();
    await page.keyboard.press("Delete");
    await expect(titlesIn(page, "Por hacer")).toHaveText(order.filter((title) => title !== "Dos"));
    const next = order[order.indexOf("Dos") + 1] ?? order[order.indexOf("Dos") - 1]!;
    await expect(button(next)).toBeFocused();
    await expect(page.getByText(`${tasks.Dos!.key} enviada a la papelera`)).toBeVisible();
    await undo.click();
    await expect(titlesIn(page, "Por hacer")).toHaveText(order);
    await expect(button("Dos")).toBeFocused();
  });

  await test.step("desde el panel, que se cierra; no sale en ninguna vista", async () => {
    await page.getByRole("link", { name: "Dos" }).click();
    const panel = page.getByRole("dialog", { name: `Tarea ${tasks.Dos!.key}` });
    await button("Dos").and(panel.getByRole("button")).click();
    // Escape cierra el menú, no el panel.
    await page.keyboard.press("Escape");
    await expect(panel.getByRole("button", { name: "Transferir…" })).toHaveCount(0);
    await expect(panel).toBeVisible();
    await button("Dos").and(panel.getByRole("button")).click();
    await panel.getByRole("button", { name: "Enviar a la papelera" }).click();
    await expect(panel).toHaveCount(0);
    await expect(undo).toBeVisible();
    // La tarjeta que lo abrió ya no está: el foco se queda en el tablero.
    await expect(page.getByRole("region", { name: "Columnas del tablero" })).toBeFocused();
    for (const view of [url, `${url}?vista=lista&subtareas=si`]) {
      await page.goto(view);
      await expect(page.getByRole("link", { name: "Uno" }), view).toBeVisible();
      await expect(page.getByText("Dos", { exact: true }), view).toHaveCount(0);
      await expect(page.getByText("Hija"), view).toHaveCount(0);
    }
    await page.goto("/me");
    await expect(page.getByText("No tienes tareas asignadas.")).toBeVisible();
  });

  await test.step("su enlace dice que está en la papelera y la restaura", async () => {
    await page.goto(`/t/${tasks.Dos!.key}`);
    await expect(page.getByText(/Esta tarea está en la papelera/)).toBeVisible();
    await expect(button("Dos")).toHaveCount(0);
    expect(await textOutsideCatalog(page)).toEqual([]);
    for (const colorScheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      expect(await violations(page), colorScheme).toEqual([]);
    }
    await page.getByRole("button", { name: "Restaurar" }).click();
    await expect(page.getByText(/Esta tarea está en la papelera/)).toHaveCount(0);
    await expect(button("Dos")).toBeVisible();
    await expect(page.getByRole("link", { name: /Hija/ })).toBeVisible();
  });

  await test.step("de «Mover a» a otro proyecto, con la columna por elegir", async () => {
    await openBoard(page, url);
    await button("Tres").focus();
    await page.keyboard.press("m");
    await page.getByRole("button", { name: "Otro tablero o proyecto…" }).click();
    const dialog = page.getByRole("dialog", { name: `Transferir ${tasks.Tres!.key}` });
    await expect(dialog.getByLabel("Proyecto")).toBeFocused();
    // Se propone el mismo proyecto, sin el tablero en el que ya está.
    await expect(dialog.getByLabel("Tablero").getByRole("option")).toHaveText(["Cocina"]);
    await expect(dialog.getByLabel("Columna").locator("option:checked")).toHaveText("Por hacer");
    await dialog.getByLabel("Proyecto").selectOption({ label: "Taller" });
    expect(await violations(page)).toEqual([]);
    await dialog.getByRole("button", { name: "Transferir" }).click();
    await expect(dialog.getByText(/elige una/)).toBeVisible();
    await dialog.getByLabel("Columna").selectOption({ index: 1 });
    await dialog.getByRole("button", { name: "Transferir" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(`${tasks.Tres!.key} transferida a Banco`)).toBeVisible();
    await expect(titlesIn(page, "Por hacer")).toHaveText(order.filter((title) => title !== "Tres"));
    // El foco no se pierde con la tarjeta.
    await expect(page.locator("[data-task-id] button:focus")).toHaveCount(1);
    await page.goto(urlOf(taller, banco));
    await expect(page.getByRole("link", { name: "Tres" })).toBeVisible();
  });

  await test.step("desde su página, y el aviso se queda en ella", async () => {
    await page.goto(`/t/${tasks.Dos!.key}`);
    await button("Dos").click();
    await page.getByRole("button", { name: "Transferir…" }).click();
    const dialog = page.getByRole("dialog", { name: `Transferir ${tasks.Dos!.key}` });
    await expect(dialog.getByLabel("Tablero")).toBeVisible();
    await dialog.getByRole("button", { name: "Transferir" }).click();
    await expect(page.getByText(`${tasks.Dos!.key} transferida a Cocina`)).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Ruta" }).getByRole("link", { name: "Cocina" }),
    ).toBeVisible();
    await expect(button("Dos")).toBeFocused();
  });

  await test.step("desde la lista: transferir y Supr", async () => {
    await page.goto(`${url}?vista=lista`);
    await page
      .getByRole("button", { name: `Mover ${tasks.Cuatro!.key}` })
      .filter({ visible: true })
      .click();
    await page.getByRole("button", { name: "Otro tablero o proyecto…" }).click();
    const dialog = page.getByRole("dialog", { name: `Transferir ${tasks.Cuatro!.key}` });
    await expect(dialog.getByLabel("Tablero")).toBeVisible();
    await dialog.getByRole("button", { name: "Transferir" }).click();
    await expect(page.getByRole("link", { name: "Cuatro" })).toHaveCount(0);
    await page.getByRole("link", { name: "Uno" }).focus();
    await page.keyboard.press("Delete");
    await expect(page.getByRole("link", { name: "Uno" })).toHaveCount(0);
    await undo.click();
    await expect(page.getByRole("link", { name: "Uno" })).toBeVisible();
  });

  await test.step("escalation.guest-view-cannot-trash-or-transfer", async () => {
    const guest = await (await browser.newContext()).newPage();
    const { invitationId } = await mutate<{ invitationId: string }>(page, "invitations.create", {
      workspaceId,
      email: "vega@foco.test",
      role: "guest",
      grant: { resourceType: "project", resourceId: casa.projectId, level: "view" },
    });
    await confirmed(guest, "vega@foco.test");
    await expect
      .poll(async () => (await guest.request.get("/api/auth/get-session")).text())
      .toContain("vega");
    await mutate(guest, "invitations.accept", { invitationId });

    await guest.goto(url);
    const card = guest.getByRole("link", { name: "Uno" });
    await expect(card).toBeVisible();
    await expect(guest.getByRole("button", { name: /^Acciones de MUD/ })).toHaveCount(0);
    await card.focus();
    await guest.keyboard.press("Delete");
    await guest.keyboard.press("m");
    await expect(guest.getByRole("dialog")).toHaveCount(0);
    await guest.goto(`${url}?vista=lista`);
    await expect(guest.getByRole("link", { name: "Uno" })).toBeVisible();
    await expect(guest.getByRole("button", { name: /^Mover MUD/ })).toHaveCount(0);
    await guest.goto(`/t/${tasks.Uno!.key}`);
    await expect(guest.getByRole("heading", { name: "Uno" })).toBeVisible();
    await expect(guest.getByRole("button", { name: /^Acciones de MUD/ })).toHaveCount(0);

    // Sin los controles, llamando a la API: se ve la tarea, así que es 403, y nada cambia.
    const direct = (path: string, input: object) =>
      guest.request.post(`/api/trpc/${path}`, { headers: { origin: WEB_URL }, data: input });
    const { taskId } = tasks.Uno!;
    expect((await direct("tasks.trash", { taskId })).status()).toBe(403);
    expect((await direct("tasks.transfer", { taskId, boardId: cocina.boardId })).status()).toBe(
      403,
    );
    const asked = encodeURIComponent(JSON.stringify({ taskId }));
    expect((await guest.request.get(`/api/trpc/tasks.destinations?input=${asked}`)).status()).toBe(
      403,
    );
    await page.goto(url);
    await expect(titlesIn(page, "Por hacer")).toHaveText(["Uno"]);

    // En la papelera la puede leer por su enlace, pero no restaurar.
    await mutate(page, "tasks.trash", { taskId });
    await guest.goto(`/t/${tasks.Uno!.key}`);
    await expect(guest.getByText(/Esta tarea está en la papelera/)).toBeVisible();
    await expect(guest.getByRole("button", { name: "Restaurar" })).toHaveCount(0);
    expect((await direct("tasks.restore", { taskId })).status()).toBe(403);

    // Y en la vista de papelera, lo mismo: solo lo de su proyecto y sin «Restaurar».
    const hidden = await mutate<{ taskId: string; key: string }>(page, "tasks.create", {
      boardId: banco.boardId,
      title: "Del taller",
    });
    await mutate(page, "tasks.trash", { taskId: hidden.taskId });
    await guest.goto(`/w/${slug}/papelera`);
    await expect(guest.getByRole("link", { name: "Uno" })).toBeVisible();
    await expect(guest.getByText("Del taller")).toHaveCount(0);
    await expect(guest.getByRole("button", { name: /^Restaurar/ })).toHaveCount(0);
    expect(await textOutsideCatalog(guest)).toEqual([]);
    await page.goto(`/w/${slug}/papelera`);
    await expect(page.getByRole("listitem").filter({ hasText: "Del taller" })).toContainText(
      "Taller",
    );
    await guest.context().close();
  });
});

/** Retiene las llamadas a un procedimiento hasta `release`; `held` son las que esperan. */
async function hold(page: Page, path: string) {
  const held: string[] = [];
  let release = () => {};
  const open = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/api/trpc/${path}*`, async (route) => {
    held.push(route.request().url());
    await open;
    await route.continue();
  });
  return { held, release };
}

test("con la red lenta o lo elegido borrado, nada se cierra, se adelanta ni se cambia solo", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await confirmed(page, "tomas@foco.test");
  await page.waitForURL("**/w/nuevo");
  await mutate(page, "workspaces.create", { name: "Lentas", key: "LEN" });
  const [workspace] = await query<{ workspaceId: string; slug: string }[]>(page, "workspaces.list");
  const { workspaceId, slug } = workspace!;
  const casa = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId,
    name: "Casa",
  });
  const board = (name: string) =>
    mutate<{ boardId: string; slug: string }>(page, "boards.create", {
      projectId: casa.projectId,
      name,
    });
  const salon = await board("Salón");
  const cocina = await board("Cocina");
  const keys: Record<string, string> = {};
  for (const title of ["Uno", "Dos", "Tres"]) {
    keys[title] = (
      await mutate<{ key: string }>(page, "tasks.create", { boardId: salon.boardId, title })
    ).key;
  }
  const url = `/w/${slug}/p/${casa.slug}/b/${salon.slug}`;
  const actions = (title: string) =>
    page.getByRole("button", { name: `Acciones de ${keys[title]}`, exact: true });

  await test.step("el envío de una tarea no cierra el panel de otra, con algo a medio escribir", async () => {
    await page.goto(url);
    await page.getByRole("link", { name: "Uno" }).click();
    const first = page.getByRole("dialog", { name: `Tarea ${keys.Uno}` });
    await actions("Uno").and(first.getByRole("button")).click();
    const slow = await hold(page, "tasks.trash");
    await first.getByRole("button", { name: "Enviar a la papelera" }).click();
    await expect.poll(() => slow.held.length).toBe(1);
    // Mientras se envía, no se puede empezar a escribir algo que se perdería.
    await expect(first.getByRole("heading", { name: "Uno" })).toBeVisible();
    await expect(first.getByRole("button", { name: "Editar el título" })).toHaveCount(0);
    await first.getByRole("button", { name: "Volver al tablero" }).click();
    await expect(first).toHaveCount(0);
    await page.getByRole("link", { name: "Dos" }).click();
    const second = page.getByRole("dialog", { name: `Tarea ${keys.Dos}` });
    await second.getByRole("button", { name: "Editar el título" }).click();
    await second.getByLabel("Título").fill("A medias");
    slow.release();
    // El aviso sale igual, y el segundo panel sigue como estaba.
    await expect(page.getByText(`${keys.Uno} enviada a la papelera`)).toBeVisible();
    await expect(second.getByLabel("Título")).toHaveValue("A medias");
  });

  await test.step("un movimiento pendiente del tablero llega antes que lo que se haga en el panel", async () => {
    await openBoard(page, url);
    const moving = await hold(page, "tasks.move");
    await actions("Tres").focus();
    await page.keyboard.press("Alt+ArrowRight");
    await expect.poll(() => moving.held.length).toBe(1);
    await page.getByRole("link", { name: "Tres" }).click();
    const panel = page.getByRole("dialog", { name: `Tarea ${keys.Tres}` });
    await actions("Tres").and(panel.getByRole("button")).click();
    const trashing = await hold(page, "tasks.trash");
    trashing.release();
    await panel.getByRole("button", { name: "Enviar a la papelera" }).click();
    await expect(panel.getByRole("button", { name: "Editar el título" })).toHaveCount(0);
    expect(trashing.held).toHaveLength(0);
    moving.release();
    await page.getByRole("button", { name: "Deshacer" }).click();
    await expect(titlesIn(page, "En progreso")).toHaveText(["Tres"]);
    // De vuelta a la primera, como la esperan los pasos siguientes.
    await actions("Tres").focus();
    await page.keyboard.press("Alt+ArrowLeft");
    await expect(titlesIn(page, "Por hacer").filter({ hasText: "Tres" })).toHaveCount(1);
  });

  await test.step("si otra sesión ya la había enviado, no se ofrece deshacer lo ajeno", async () => {
    const task = await mutate<{ taskId: string; key: string }>(page, "tasks.create", {
      boardId: salon.boardId,
      title: "Ajena",
    });
    await openBoard(page, url);
    const card = page.getByRole("button", { name: `Acciones de ${task.key}`, exact: true });
    await card.focus();
    await mutate(page, "tasks.trash", { taskId: task.taskId });
    await page.keyboard.press("Delete");
    await expect(page.getByText(`${task.key} ya estaba en la papelera`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Deshacer" })).toHaveCount(0);
    await expect(card).toHaveCount(0);
  });

  await test.step("la transferencia no se cancela mientras viaja, ni elige sola otro destino", async () => {
    await mutate(page, "tasks.create", { boardId: salon.boardId, title: "Relleno" });
    await page.goto(url);
    await actions("Dos").click();
    await page.getByRole("button", { name: "Transferir…" }).click();
    const dialog = page.getByRole("dialog", { name: `Transferir ${keys.Dos}` });
    await dialog.getByLabel("Columna").selectOption({ label: "En progreso" });
    // Otra sesión borra la columna elegida.
    const { columns } = await query<{ columns: { id: string; name: string }[] }>(
      page,
      "tasks.list",
      { boardId: cocina.boardId },
    );
    await mutate(page, "columns.delete", {
      columnId: columns.find((column) => column.name === "En progreso")!.id,
      targetColumnId: columns.find((column) => column.name === "Por hacer")!.id,
    });
    const slow = await hold(page, "tasks.transfer");
    await dialog.getByRole("button", { name: "Transferir" }).click();
    await expect.poll(() => slow.held.length).toBe(1);
    await page.keyboard.press("Escape");
    await expect(dialog.getByRole("button", { name: "Transfiriendo…" })).toBeVisible();
    slow.release();
    await expect(dialog.getByText(/ya no existen/)).toBeVisible();
    await expect(dialog.getByLabel("Columna")).toHaveValue("");
    await dialog.getByRole("button", { name: "Transferir" }).click();
    await expect(dialog.getByText(/elige otra opción/)).toBeVisible();
    await expect(dialog.getByLabel("Columna")).toBeFocused();
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Dos" })).toBeVisible();
  });

  await test.step("en la lista, Supr espera al movimiento pendiente; sin filas, el foco se queda", async () => {
    await page.goto(`${url}?vista=lista`);
    await page
      .getByRole("button", { name: `Mover ${keys.Tres}` })
      .filter({ visible: true })
      .click();
    const dialog = page.getByRole("dialog", { name: `Mover ${keys.Tres}` });
    await dialog.getByRole("radio", { name: "En progreso" }).check();
    const moving = await hold(page, "tasks.move");
    let trashed = 0;
    page.on("request", (request) => {
      if (request.url().includes("tasks.trash")) trashed += 1;
    });
    await dialog.getByRole("button", { name: "Mover", exact: true }).click();
    await expect.poll(() => moving.held.length).toBe(1);
    await page.getByRole("link", { name: "Tres" }).focus();
    await page.keyboard.press("Delete");
    await expect(page.getByRole("link", { name: "Tres" })).toBeFocused();
    expect(trashed).toBe(0);
    moving.release();
    await expect(page.getByText(`${keys.Tres} enviada a la papelera`)).toBeVisible();
    await page.getByRole("button", { name: "Deshacer" }).click();
    const row = page.getByRole("row").filter({ hasText: "Tres" });
    await expect(row.getByText("En progreso").filter({ visible: true })).toBeVisible();

    for (const title of ["Tres", "Dos", "Relleno"]) {
      await page.getByRole("link", { name: title }).focus();
      await page.keyboard.press("Delete");
      await expect(page.getByRole("link", { name: title })).toHaveCount(0);
    }
    await expect(page.getByRole("region", { name: "Lista de tareas" })).toBeFocused();
  });
});

test("la vista de papelera lista lo enviado, restaura y sigue con «Ver más»", async ({ page }) => {
  test.setTimeout(120_000);
  // Trece horas por delante de UTC: la hora del envío es la de la cuenta, no la del servidor.
  await confirmed(page, "candela@foco.test", "Pacific/Auckland");
  await page.waitForURL("**/w/nuevo");
  await mutate(page, "workspaces.create", { name: "Trastero", key: "TRA" });
  const [workspace] = await query<{ workspaceId: string; slug: string }[]>(page, "workspaces.list");
  const { workspaceId, slug } = workspace!;
  const casa = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId,
    name: "Casa",
  });
  const board = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: casa.projectId,
    name: "Salón",
  });
  const create = (title: string, parentId?: string) =>
    mutate<{ taskId: string; key: string }>(page, "tasks.create", {
      boardId: board.boardId,
      title,
      ...(parentId === undefined ? {} : { parentId }),
    });
  const trash = (taskId: string) => mutate(page, "tasks.trash", { taskId });
  const boardUrl = `/w/${slug}/p/${casa.slug}/b/${board.slug}`;
  const parent = await create("Con familia");
  const child = await create("Primera hija", parent.taskId);
  await create("Segunda hija", parent.taskId);
  await trash(child.taskId);

  const list = page.getByRole("region", { name: "Tareas en la papelera" });
  const row = (title: string) => list.getByRole("listitem").filter({ hasText: title });
  const restore = (key: string) => page.getByRole("button", { name: `Restaurar ${key}` });

  await test.step("se llega desde el tablero, con lo que se acaba de enviar", async () => {
    await openBoard(page, boardUrl);
    await page.getByRole("button", { name: `Acciones de ${parent.key}` }).focus();
    await page.keyboard.press("Delete");
    await expect(page.getByRole("button", { name: "Deshacer" })).toBeVisible();
    await page
      .getByRole("navigation", { name: "Navegación principal" })
      .getByRole("link", { name: "Papelera" })
      .click();
    await page.waitForURL(`**/w/${slug}/papelera`);
    await expect(list.getByRole("listitem").getByRole("link")).toHaveText([
      "Con familia",
      "Primera hija",
    ]);
    await expect(row("Con familia")).toContainText("Subtareas que vuelven con ella: 1");
    const sent = await query<{ tasks: { trashedAt: string }[] }>(page, "trash.list", {
      workspaceId,
    });
    const time = new Intl.DateTimeFormat("es", {
      timeStyle: "short",
      timeZone: "Pacific/Auckland",
    }).format(new Date(sent.tasks[0]!.trashedAt));
    await expect(row("Con familia").getByText(/^Enviada el/)).toContainText(time);
    // La hija que se envió antes espera a su padre.
    await expect(row("Primera hija")).toContainText("restaura antes esa");
    await expect(restore(child.key)).toHaveCount(0);
    expect(await textOutsideCatalog(page)).toEqual([]);
    for (const colorScheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
      expect(await violations(page), colorScheme).toEqual([]);
    }
  });

  await test.step("restaurar la devuelve a su sitio y el foco sigue en la lista", async () => {
    await restore(parent.key).click();
    await expect(page.getByRole("link", { name: "Con familia" })).toHaveCount(0);
    await expect(page.getByRole("status").getByText(`${parent.key} restaurada`)).toBeVisible();
    await expect(page.getByRole("link", { name: "Primera hija" })).toBeFocused();
    await restore(child.key).click();
    await expect(page.getByText("La papelera está vacía")).toBeVisible();
    await expect(list).toBeFocused();
    await page.goto(boardUrl);
    await expect(titlesIn(page, "Por hacer")).toHaveText(["Con familia"]);
  });

  await test.step("más de una página, y en móvil sin desplazamiento a lo ancho", async () => {
    for (let i = 1; i <= 52; i += 1) await trash((await create(`Trasto ${i}.`)).taskId);
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto(`/w/${slug}/papelera`);
    const links = list.getByRole("listitem").getByRole("link");
    await expect(links).toHaveCount(50);
    expect((await links.first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // Si falla, se dice y se puede repetir; restaurar entonces no pierde el foco.
    await page.route("**/api/trpc/trash.list*", (route) => route.abort());
    const moreButton = page.getByRole("button", { name: "Ver más" });
    await moreButton.click();
    await expect(page.getByText("No se han podido cargar más tareas.")).toBeVisible();
    await page.unroute("**/api/trpc/trash.list*");
    const newest = await query<{ tasks: { key: string }[] }>(page, "trash.list", { workspaceId });
    await restore(newest.tasks[0]!.key).click();
    await expect(page.getByRole("link", { name: "Trasto 52." })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Trasto 51." })).toBeFocused();
    // Otra sesión restaura una de las que se ven: «Ver más» no se salta ninguna.
    const seen = await query<{ tasks: { taskId: string }[] }>(page, "trash.list", { workspaceId });
    await mutate(page, "tasks.restore", { taskId: seen.tasks[3]!.taskId });
    await moreButton.click();
    await expect(page.getByRole("link", { name: "Trasto 1.", exact: true })).toBeFocused();
    await expect(page.getByRole("button", { name: "Ver más" })).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });

  await test.step("perdido el acceso, lo leído deja de mostrarse", async () => {
    await expect(page.getByRole("link", { name: "Trasto 40." })).toBeVisible();
    await mutate(page, "workspaces.delete", { workspaceId, confirmKey: "TRA" });
    await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByText("Ya no tienes acceso a esta papelera.")).toBeVisible();
    await expect(page.getByText("Trasto 40.")).toHaveCount(0);
  });
});
