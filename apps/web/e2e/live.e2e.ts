// Tiempo real en la interfaz (PRD §9, FLUJO §7) entre dos personas: lo que una cambia aparece en la
// otra sin recargar; al cortarse la red, «Reconectando…» y puesta al día sola al volver; y un cambio
// ajeno no deshace el propio que aún viaja.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { violations } from "./support/axe";
import { WEB_URL } from "./support/env";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

async function confirmed(page: Page, email: string) {
  await signUp(page, email);
  await page.goto(await linkFromMailbox(page, email, "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await expect
    .poll(async () => (await page.request.get("/api/auth/get-session")).text())
    .toContain(email);
}

const column = (page: Page, name: string) =>
  page.getByRole("region", { name: `Columna ${name}`, exact: true });
const titlesIn = (page: Page, name: string) =>
  column(page, name).getByRole("heading", { level: 3 });
const chip = (page: Page) => page.getByText("Reconectando…").filter({ visible: true });

type Marked = typeof globalThis & { focoSame?: true; focoMoved?: string[] };
/** La página no se ha vuelto a cargar desde que se marcó. */
const mark = (page: Page) => page.evaluate(() => void ((globalThis as Marked).focoSame = true));
const isSame = (page: Page) => page.evaluate(() => (globalThis as Marked).focoSame === true);
/** Las tarjetas que se han animado desde la última vez. */
const animated = (page: Page) =>
  page.evaluate(() => {
    const moved = (globalThis as Marked).focoMoved ?? [];
    (globalThis as Marked).focoMoved = [];
    return moved;
  });

test("dos personas en un tablero: cambios en vivo, corte de red y pérdida de acceso", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  await confirmed(page, "berta@foco.test");
  await mutate(page, "workspaces.create", { name: "Vivo", key: "VIV" });
  const [workspace] = await query<{ workspaceId: string; slug: string }[]>(page, "workspaces.list");
  const { workspaceId, slug } = workspace!;
  const project = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId,
    name: "Obra",
  });
  const board = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Planta",
  });
  const { columns } = await query<{ columns: { id: string; name: string }[] }>(page, "tasks.list", {
    boardId: board.boardId,
  });
  const columnId = (name: string) => columns.find((other) => other.name === name)!.id;
  const tasks: Record<string, { taskId: string; key: string }> = {};
  for (const title of ["Uno", "Dos", "Tres"]) {
    tasks[title] = await mutate(page, "tasks.create", { boardId: board.boardId, title });
  }
  /** Lo que hace la otra persona, desde su sesión. */
  const move = (title: string, to: string) =>
    mutate(page, "tasks.move", { taskId: tasks[title]!.taskId, columnId: columnId(to) });
  const update = (title: string, changes: object) =>
    mutate(page, "tasks.update", { taskId: tasks[title]!.taskId, changes });

  const context = await browser.newContext();
  await context.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const id = (this as HTMLElement).dataset.taskId;
      if (id !== undefined) ((globalThis as Marked).focoMoved ??= []).push(id);
      return animate.apply(this, args);
    };
  });
  const other = await context.newPage();
  await confirmed(other, "diego@foco.test");
  const { invitationId } = await mutate<{ invitationId: string }>(page, "invitations.create", {
    workspaceId,
    email: "diego@foco.test",
    role: "member",
  });
  await mutate(other, "invitations.accept", { invitationId });
  const url = `/w/${slug}/p/${project.slug}/b/${board.slug}`;
  /** Abre una dirección y espera a oír todos sus canales. */
  const open = async (path: string) => {
    const joined = other
      .waitForEvent("websocket")
      .then((socket) =>
        socket.waitForEvent("framereceived", (frame) => String(frame.payload).includes("resync")),
      );
    await other.goto(path);
    await joined;
    await mark(other);
  };
  /** Retiene la próxima lectura de tareas de `other`, ya respondida por el servidor. */
  const holdList = async () => {
    const answered = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    await other.route(
      /tasks\.list/,
      async (route) => {
        const response = await route.fetch();
        answered.resolve();
        await held.promise;
        // La página pudo cancelarla entretanto.
        await route.fulfill({ response }).catch(() => undefined);
      },
      { times: 1 },
    );
    return { answered: answered.promise, release: held.resolve };
  };

  await test.step("mover, renombrar y crear aparece sin recargar, con la recolocación animada", async () => {
    await open(url);
    await expect(titlesIn(other, "Por hacer")).toHaveCount(3);
    await animated(other);
    await other.getByRole("link", { name: "Dos" }).focus();
    await move("Dos", "En progreso");
    await expect(titlesIn(other, "En progreso")).toHaveText(["Dos"]);
    await expect(other.getByRole("link", { name: "Dos" })).toBeFocused();
    expect(await animated(other)).toContain(tasks.Dos!.taskId);
    await update("Dos", { title: "Dos bis" });
    await expect(titlesIn(other, "En progreso")).toHaveText(["Dos bis"]);
    await mutate(page, "tasks.create", { boardId: board.boardId, title: "Cuatro" });
    await expect(titlesIn(other, "Por hacer")).toHaveCount(3);
    await mutate(page, "boards.rename", { boardId: board.boardId, name: "Planta baja" });
    await expect(other.getByRole("heading", { name: "Planta baja", level: 1 })).toBeVisible();
    expect(await isSame(other)).toBe(true);
  });

  await test.step("con movimiento reducido, la tarjeta aparece en su sitio sin animación", async () => {
    await other.emulateMedia({ reducedMotion: "reduce" });
    await animated(other);
    await move("Dos", "Hecho");
    await expect(titlesIn(other, "Hecho")).toHaveText(["Dos bis"]);
    expect(await animated(other)).toEqual([]);
    await other.emulateMedia({ reducedMotion: null });
  });

  await test.step("un cambio ajeno no deshace el propio que aún viaja", async () => {
    let send!: () => void;
    const held = new Promise<void>((resolve) => (send = resolve));
    await other.route("**/api/trpc/tasks.move*", async (route) => {
      await held;
      await route.continue();
    });
    await animated(other);
    await other
      .getByRole("listitem")
      .filter({ has: other.getByRole("heading", { level: 3, name: "Uno", exact: true }) })
      .dragTo(column(other, "En progreso"));
    await expect(titlesIn(other, "En progreso")).toHaveText(["Uno"]);
    await update("Dos", { title: "Dos ter" });
    // Tiempo de sobra para que llegue el aviso y se releyera.
    await other.waitForTimeout(1_000);
    await expect(titlesIn(other, "En progreso")).toHaveText(["Uno"]);
    await expect(titlesIn(other, "Hecho")).toHaveText(["Dos bis"]);
    send();
    await expect(titlesIn(other, "Hecho")).toHaveText(["Dos ter"]);
    await expect(titlesIn(other, "En progreso")).toHaveText(["Uno"]);
    // El propio se pinta al instante, sin deslizarse.
    expect(await animated(other)).not.toContain(tasks.Uno!.taskId);
    await other.unroute("**/api/trpc/tasks.move*");
  });

  await test.step("mientras se arrastra, las tarjetas no se mueven bajo el puntero", async () => {
    const box = (await titlesIn(other, "En progreso").boundingBox())!;
    await other.mouse.move(box.x + 10, box.y + 5);
    await other.mouse.down();
    await other.mouse.move(box.x + 40, box.y + 40, { steps: 5 });
    await update("Dos", { title: "Dos cuater" });
    await other.waitForTimeout(800);
    await expect(titlesIn(other, "Hecho")).toHaveText(["Dos ter"]);
    await other.mouse.up();
    await expect(titlesIn(other, "Hecho")).toHaveText(["Dos cuater"]);
    await expect(titlesIn(other, "En progreso")).toHaveText(["Uno"]);

    // Tampoco con una lectura que ya viajaba al empezar.
    const { answered, release } = await holdList();
    await update("Dos", { title: "Dos quinquies" });
    await answered;
    await other.mouse.move(box.x + 10, box.y + 5);
    await other.mouse.down();
    await other.mouse.move(box.x + 40, box.y + 40, { steps: 5 });
    release();
    await other.waitForTimeout(500);
    await expect(titlesIn(other, "Hecho")).toHaveText(["Dos cuater"]);
    await other.mouse.up();
    await expect(titlesIn(other, "Hecho")).toHaveText(["Dos quinquies"]);
  });

  await test.step("la tarea abierta se actualiza sin cerrarse ni perder lo que se escribe", async () => {
    await other.getByRole("link", { name: "Tres" }).click();
    const panel = other.getByRole("dialog", { name: `Tarea ${tasks.Tres!.key}` });
    const editor = panel.getByRole("button", { name: /descripción/i }).first();
    await editor.click();
    const draft = panel.getByRole("textbox", { name: /descripción/i });
    await draft.fill("A medio escribir");
    await update("Tres", { title: "Tres bis", priority: "urgent" });
    await expect(panel.getByText("Tres bis")).toBeVisible();
    await expect(draft).toHaveValue("A medio escribir");

    // El foco de otra persona cambia el tiempo dedicado, sin decir de quién es (PRD DP-20).
    await expect(panel.getByText(/^Tiempo dedicado/)).toHaveCount(0);
    await mutate(page, "focus.start", { kind: "focus", taskId: tasks.Tres!.taskId });
    await page.waitForTimeout(1_000);
    await expect(panel.getByText(/^Tiempo dedicado/)).toHaveCount(0);
    await mutate(page, "focus.stop", {});
    await expect(panel.getByText(/^Tiempo dedicado/)).toBeVisible();
    await expect(draft).toHaveValue("A medio escribir");

    // Otra persona guarda la suya antes: se avisa, se enseña y solo se reemplaza a propósito.
    await update("Tres", { descriptionMd: "La de la otra persona" });
    await panel.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(panel.getByRole("alert")).toContainText("Alguien ha cambiado la descripción");
    await expect(draft).toHaveValue("A medio escribir");
    const saved = panel.getByRole("region", { name: "Descripción guardada ahora" });
    await expect(saved).toContainText("La de la otra persona");
    expect(await violations(other)).toEqual([]);
    const replace = panel.getByRole("button", { name: "Reemplazar la guardada" });
    // Si cambia otra vez mientras se mira, no se pisa: la nueva hay que verla y volver a decirlo.
    await update("Tres", { descriptionMd: "La última de la otra persona", title: "Tres tris" });
    await expect(panel.getByRole("heading", { name: "Tres tris" })).toBeVisible();
    await replace.click();
    await expect(saved).toContainText("La última de la otra persona");
    await expect(panel.getByRole("alert")).toContainText("Alguien ha cambiado la descripción");
    await expect(draft).toHaveValue("A medio escribir");
    await replace.click();
    await expect(draft).toHaveCount(0);
    await expect(panel.getByText("A medio escribir")).toBeVisible();
    await expect(panel.getByText("La última de la otra persona")).toHaveCount(0);
    await update("Tres", { title: "Tres bis" });
    await expect(panel.getByRole("heading", { name: "Tres bis" })).toBeVisible();
    expect(await isSame(other)).toBe(true);
  });

  await test.step("un tablero que no cabe entero dice en qué columna faltan tarjetas", async () => {
    await open(url);
    const column = other.getByRole("region", { name: "Columna Por hacer" });
    const before = await titlesIn(other, "Por hacer").count();
    // Desde la lectura que trae el cambio: puede haber otra en camino, la de la suscripción.
    await other.route(/tasks\.list/, async (route) => {
      const response = await route.fetch();
      const text = await response.text();
      // Las tarjetas que faltan son de la primera columna: «Por hacer».
      const body = text.includes("Tres ter") ? text.replace('"hidden":0', '"hidden":1200') : text;
      await route.fulfill({ response, body });
    });
    await update("Tres", { title: "Tres ter" });
    await expect(column).toContainText(`Se muestran ${before} de ${before + 1200}.`);
    await expect(column.getByRole("heading", { level: 2 })).toContainText(String(before + 1200));
    await expect(other.getByRole("region", { name: "Columna Hecho" })).not.toContainText(
      "Se muestran",
    );
    await other.unroute(/tasks\.list/);
    await update("Tres", { title: "Tres bis" });
    await expect(column).not.toContainText("Se muestran");
  });

  await test.step("en la lista también", async () => {
    await open(`${url}?vista=lista`);
    await expect(other.getByRole("link", { name: "Tres bis" })).toBeVisible();
    await update("Tres", { title: "Tres" });
    await expect(other.getByRole("link", { name: "Tres", exact: true })).toBeVisible();

    // Lo que cambia mientras viaja la primera lectura de otro orden, que ya salió sin ello.
    const { answered, release } = await holdList();
    await other.getByRole("columnheader", { name: "Título" }).getByRole("button").click();
    await answered;
    await update("Tres", { title: "Tres tarde" });
    await other.waitForTimeout(500);
    release();
    await expect(other.getByRole("link", { name: "Tres tarde" })).toBeVisible();
    expect(await isSame(other)).toBe(true);
  });

  await test.step("Mis tareas también, y lo que cambia antes de conectar no se pierde", async () => {
    const { people } = await query<{ people: { userId: string; role: string }[] }>(
      page,
      "people.list",
      { workspaceId },
    );
    const { userId } = people.find((person) => person.role === "member")!;
    await open("/me");
    await expect(other.getByRole("link", { name: "Uno" })).toHaveCount(0);
    await mutate(page, "tasks.setAssignees", { taskId: tasks.Uno!.taskId, userIds: [userId] });
    await expect(other.getByRole("link", { name: "Uno" })).toBeVisible();

    // El socket no se abre hasta que otra persona ha cambiado el nombre del tablero.
    let connect!: () => void;
    const held = new Promise<void>((resolve) => (connect = resolve));
    const late = await context.newPage();
    await late.routeWebSocket(/\/ws$/, async (socket) => {
      await held;
      socket.connectToServer();
    });
    await late.goto(url);
    await expect(late.getByRole("heading", { name: "Planta baja", level: 1 })).toBeVisible();
    await mutate(page, "boards.rename", { boardId: board.boardId, name: "Planta alta" });
    await late.waitForTimeout(500);
    await expect(late.getByRole("heading", { name: "Planta baja", level: 1 })).toBeVisible();
    connect();
    await expect(late.getByRole("heading", { name: "Planta alta", level: 1 })).toBeVisible();
    await late.close();
  });

  await test.step("sin red: «Reconectando…»; al volver se pone al día sola", async () => {
    await open(url);
    await move("Dos", "Por hacer");
    await expect(titlesIn(other, "Hecho")).toHaveCount(0);
    await context.setOffline(true);
    await expect(chip(other)).toHaveCount(1);
    expect(await textOutsideCatalog(other)).toEqual([]);
    expect(await violations(other)).toEqual([]);
    await move("Dos", "Cerrada");
    await update("Dos", { title: "Dos" });
    await other.waitForTimeout(500);
    await expect(titlesIn(other, "Cerrada")).toHaveCount(0);
    await context.setOffline(false);
    await expect(titlesIn(other, "Cerrada")).toHaveText(["Dos"]);
    await expect(chip(other)).toHaveCount(0);
    expect(await isSame(other)).toBe(true);
  });

  await test.step("un cambio de rol se nota, y quien pierde el acceso deja de ver el tablero en el acto", async () => {
    const { people } = await query<{ people: { userId: string; role: string }[] }>(
      page,
      "people.list",
      { workspaceId },
    );
    const { userId } = people.find((person) => person.role === "member")!;
    // Antes, un cambio de rol: aparece y desaparece lo que solo hace un admin.
    await other.getByRole("button", { name: "Acciones de Obra" }).click();
    await expect(other.getByRole("button", { name: "Renombrar" })).toBeVisible();
    await expect(other.getByRole("button", { name: "Archivar" })).toHaveCount(0);
    await mutate(page, "people.changeRole", { workspaceId, userId, role: "admin" });
    await expect(other.getByRole("button", { name: "Archivar" })).toBeVisible();
    await mutate(page, "people.changeRole", { workspaceId, userId, role: "member" });
    await expect(other.getByRole("button", { name: "Archivar" })).toHaveCount(0);

    await mutate(page, "people.remove", { workspaceId, userId });
    await expect(other.getByRole("heading", { name: "No encontramos esto" })).toBeVisible();
    await expect(other.getByRole("heading", { level: 3 })).toHaveCount(0);
  });

  await test.step("con la sesión cerrada en otra parte lo dice y ofrece volver a entrar", async () => {
    const joined = page
      .waitForEvent("websocket")
      .then((socket) =>
        socket.waitForEvent("framereceived", (frame) => String(frame.payload).includes("resync")),
      );
    const here = `${url}?vista=tablero`;
    await page.goto(here);
    await joined;
    // Otra pestaña cierra la sesión.
    const response = await page.request.post("/api/auth/sign-out", {
      headers: { origin: WEB_URL },
      data: {},
    });
    expect(response.ok()).toBe(true);
    await expect(
      page.getByText("Tu sesión se ha cerrado.").filter({ visible: true }),
    ).toBeVisible();
    await expect(titlesIn(page, "Cerrada")).toHaveText(["Dos"]);
    expect(await violations(page)).toEqual([]);
    // Entrar sin salir de la página lo prueba sign-in-again.
    await page.getByRole("button", { name: "Volver a entrar" }).click();
    await expect(page.getByRole("dialog", { name: "Vuelve a entrar" })).toBeVisible();
  });
});
