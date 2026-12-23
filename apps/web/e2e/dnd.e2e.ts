// Arrastrar y soltar (DESIGN-SYSTEM §7 y §9): una tarjeta va a otra columna o a otro hueco con
// movimiento optimista; si el servidor lo rechaza, vuelve a su sitio con un toast y «Reintentar».
// dnd.drop-from-foreign-source-ignored: soltar algo de fuera del tablero no mueve nada.
// dnd.drag-data-not-trusted: un movimiento con ids falsificados lo rechaza el servidor.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { WEB_URL } from "./support/env";
import { expect, test } from "./support/test";

async function setUp(page: Page) {
  await signUp(page, "gael@foco.test");
  await page.goto(await linkFromMailbox(page, "gael@foco.test", "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");
  await page.getByLabel("Nombre").fill("Taller Gael");
  await expect(page.getByRole("status").filter({ hasText: "/w/" })).toBeVisible();
  await page.getByRole("button", { name: "Crear workspace" }).click();
  await page.waitForURL("**/ajustes/personas?nuevo=1");
  const [workspace] = await query<{ workspaceId: string; slug: string }[]>(page, "workspaces.list");
  const project = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId: workspace!.workspaceId,
    name: "Obra",
  });
  const board = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Fases",
  });
  const other = await mutate<{ boardId: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Otro",
  });
  const ids: Record<string, string> = {};
  for (const title of ["Uno", "Dos", "Tres"]) {
    ids[title] = (
      await mutate<{ taskId: string }>(page, "tasks.create", { boardId: board.boardId, title })
    ).taskId;
  }
  await page.goto(`/w/${workspace!.slug}/p/${project.slug}/b/${board.slug}`);
  return { board, other, ids };
}

const column = (page: Page, name: string) =>
  page.getByRole("region", { name: `Columna ${name}`, exact: true });
const card = (page: Page, title: string) => page.getByRole("article").filter({ hasText: title });
const titlesIn = (page: Page, name: string) =>
  column(page, name).getByRole("heading", { level: 3 });

test("arrastrar mueve entre columnas y dentro de una; si falla, vuelve con «Reintentar»", async ({
  page,
}) => {
  const { board, other, ids } = await setUp(page);
  await expect(titlesIn(page, "Por hacer")).toHaveText(["Uno", "Dos", "Tres"]);

  // A otra columna: al instante y anunciado.
  await card(page, "Dos").dragTo(column(page, "En progreso"));
  await expect(titlesIn(page, "En progreso")).toHaveText(["Dos"]);
  await expect(titlesIn(page, "Por hacer")).toHaveText(["Uno", "Tres"]);
  await expect(page.locator("output").filter({ has: page.locator("ul") })).toContainText(
    "movida a En progreso, posición 1 de 1",
  );

  // Dentro de la columna: sobre la mitad de arriba de «Uno», queda antes.
  const committed = page.waitForResponse((r) => r.url().includes("tasks.move") && r.ok());
  await card(page, "Tres").dragTo(card(page, "Uno"), { targetPosition: { x: 20, y: 4 } });
  await expect(titlesIn(page, "Por hacer")).toHaveText(["Tres", "Uno"]);
  await committed;
  // Soltarla sobre sí misma no la mueve (no se va al final de la columna).
  await card(page, "Tres").dragTo(card(page, "Tres"), {
    sourcePosition: { x: 20, y: 20 },
    targetPosition: { x: 120, y: 60 },
  });
  await page.waitForTimeout(300);
  await expect(titlesIn(page, "Por hacer")).toHaveText(["Tres", "Uno"]);
  await page.reload();
  await expect(titlesIn(page, "Por hacer")).toHaveText(["Tres", "Uno"]);
  await expect(titlesIn(page, "En progreso")).toHaveText(["Dos"]);

  // El servidor falla: la tarjeta vuelve y el toast ofrece reintentar.
  await page.route("**/api/trpc/tasks.move*", (route) =>
    route.fulfill({ status: 500, body: "fallo" }),
  );
  await card(page, "Uno").dragTo(column(page, "Hecho"));
  const toast = page.locator("output li").filter({ hasText: "No se ha podido mover" });
  await expect(toast).toBeVisible();
  await expect(titlesIn(page, "Hecho")).toHaveCount(0);
  await expect(titlesIn(page, "Por hacer")).toHaveText(["Tres", "Uno"]);
  await page.unroute("**/api/trpc/tasks.move*");
  await toast.getByRole("button", { name: "Reintentar" }).click();
  await expect(titlesIn(page, "Hecho")).toHaveText(["Uno"]);

  // dnd.drop-from-foreign-source-ignored: un texto o un archivo soltados desde fuera no mueven nada.
  let moves = 0;
  page.on("request", (request) => {
    if (request.url().includes("tasks.move")) moves += 1;
  });
  await column(page, "Cerrada").evaluate((target) => {
    const data = new DataTransfer();
    data.setData("text/plain", JSON.stringify({ kind: "foco-card", taskId: "x" }));
    data.items.add(new File(["hola"], "nota.txt", { type: "text/plain" }));
    for (const type of ["dragenter", "dragover", "drop"]) {
      target.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }),
      );
    }
  });
  await page.waitForTimeout(300);
  expect(moves).toBe(0);
  await expect(titlesIn(page, "Cerrada")).toHaveCount(0);

  // dnd.drag-data-not-trusted: una columna de otro tablero o una tarjeta de referencia ajena no
  // existen para el servidor, y la tarea no se mueve.
  const otherList = await query<{ columns: { id: string }[] }>(page, "tasks.list", {
    boardId: other.boardId,
  });
  for (const input of [
    { taskId: ids["Tres"], columnId: otherList.columns[0]!.id },
    { taskId: ids["Tres"], columnId: otherList.columns[0]!.id, afterTaskId: ids["Uno"] },
  ]) {
    const response = await page.request.post("/api/trpc/tasks.move", {
      headers: { origin: WEB_URL },
      data: input,
    });
    expect(response.status()).toBe(404);
  }
  const after = await query<{
    tasks: { id: string; columnId: string }[];
    columns: { id: string }[];
  }>(page, "tasks.list", { boardId: board.boardId });
  expect(after.tasks.find((task) => task.id === ids["Tres"])!.columnId).toBe(after.columns[0]!.id);

  // En cola con un servidor lento: mientras «A» se guarda, «B» espera y «D» se suelta encima de «C».
  // La vecina de «C» se busca al mover «D» (ya no es «B»), y quien se fue a escribir conserva el foco.
  const keys: Record<string, string> = {};
  for (const title of ["Pieza A", "Pieza B", "Pieza C", "Pieza D"]) {
    keys[title] = (
      await mutate<{ key: string }>(page, "tasks.create", { boardId: board.boardId, title })
    ).key;
  }
  await page.reload();
  await expect(titlesIn(page, "Por hacer")).toHaveCount(5);
  await page.route("**/api/trpc/tasks.move*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  for (const title of ["Pieza A", "Pieza B"]) {
    await page.getByRole("button", { name: `Acciones de ${keys[title]}`, exact: true }).focus();
    await page.keyboard.press("Alt+ArrowRight");
  }
  await card(page, "Pieza D").dragTo(card(page, "Pieza C"), { targetPosition: { x: 20, y: 4 } });
  await page.getByRole("button", { name: "Nueva tarea en Por hacer" }).click();
  const draft = page.getByLabel("Título de la tarea");
  await draft.fill("Un borrador");
  // El borrador se escribió con «B» aún en la cola: si no, la prueba no diría nada.
  await expect(titlesIn(page, "En progreso")).toHaveText(["Pieza A", "Dos"]);
  await expect(titlesIn(page, "Por hacer")).toHaveText(["Tres", "Pieza D", "Pieza C"], {
    timeout: 15_000,
  });
  await expect(titlesIn(page, "En progreso")).toHaveText(["Pieza B", "Pieza A", "Dos"]);
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue("Un borrador");
  // El alta rápida tiene su propio `output`: el de los toasts es el que lleva la lista.
  const toasts = page.locator("output").filter({ has: page.locator("ul") });
  await expect(toasts).toContainText(`${keys["Pieza D"]} movida a Por hacer`);
  await expect(page.locator("output li")).toHaveCount(0);
});
