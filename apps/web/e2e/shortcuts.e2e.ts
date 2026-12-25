// «Mover a» y atajos (FLUJO §8, DESIGN-SYSTEM §7): el tablero se opera entero con teclado. Alt+flechas
// mueven, Mayús+F10 abre las acciones de la tarjeta y una tecla (M, reasignable y desactivable en
// /ajustes/atajos) abre «Mover a». Cada movimiento se anuncia y el foco se queda en la tarjeta.
// a11y.shortcuts-ignored-in-inputs: escribiendo en un campo, ninguna tecla es un atajo.
import type { Page } from "@playwright/test";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { openBoard } from "./support/board";
import { expect, test } from "./support/test";

async function setUp(page: Page) {
  await signUp(page, "iker@foco.test");
  await page.goto(await linkFromMailbox(page, "iker@foco.test", "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");
  await page.getByLabel("Nombre").fill("Taller Iker");
  await expect(page.getByRole("status").filter({ hasText: "/w/" })).toBeVisible();
  await page.getByRole("button", { name: "Crear workspace" }).click();
  await page.waitForURL("**/ajustes/personas?nuevo=1");
  const [workspace] = await query<{ workspaceId: string; slug: string }[]>(page, "workspaces.list");
  const project = await mutate<{ projectId: string; slug: string }>(page, "projects.create", {
    workspaceId: workspace!.workspaceId,
    name: "Casa",
  });
  const board = await mutate<{ boardId: string; slug: string }>(page, "boards.create", {
    projectId: project.projectId,
    name: "Reforma",
  });
  const keys: Record<string, string> = {};
  for (const title of ["Uno", "Dos", "Tres"]) {
    keys[title] = (
      await mutate<{ key: string }>(page, "tasks.create", { boardId: board.boardId, title })
    ).key;
  }
  const url = `/w/${workspace!.slug}/p/${project.slug}/b/${board.slug}`;
  await page.goto(url);
  return { url, keys };
}

const column = (page: Page, name: string) =>
  page.getByRole("region", { name: `Columna ${name}`, exact: true });
const titlesIn = (page: Page, name: string) =>
  column(page, name).getByRole("heading", { level: 3 });
const status = (page: Page) => page.locator("output").filter({ has: page.locator("ul") });

test("el tablero se opera con teclado: atajos, «Mover a» y ajustes", async ({ page }) => {
  const { url, keys } = await setUp(page);
  const button = (title: string) =>
    page.getByRole("button", { name: `Acciones de ${keys[title]}`, exact: true });

  // Alt+→ lleva la tarjeta a la siguiente columna; el foco la sigue y el resultado se anuncia.
  await button("Uno").focus();
  await page.keyboard.press("Alt+ArrowRight");
  await expect(titlesIn(page, "En progreso")).toHaveText(["Uno"]);
  await expect(button("Uno")).toBeFocused();
  await expect(status(page)).toContainText(`${keys["Uno"]} movida a En progreso, posición 1 de 1`);

  // Dos Alt+→ seguidos avanzan dos columnas: cada uno parte de donde dejó el anterior.
  await page.keyboard.press("Alt+ArrowRight");
  await page.keyboard.press("Alt+ArrowRight");
  await expect(titlesIn(page, "Cerrada")).toHaveText(["Uno"]);
  await page.keyboard.press("Alt+ArrowLeft");
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(titlesIn(page, "En progreso")).toHaveText(["Uno"]);
  await expect(button("Uno")).toBeFocused();

  // Alt+↓ y Alt+↑ cambian la posición en la columna.
  await button("Dos").focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(titlesIn(page, "Por hacer")).toHaveText(["Tres", "Dos"]);
  await expect(button("Dos")).toBeFocused();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(titlesIn(page, "Por hacer")).toHaveText(["Dos", "Tres"]);

  // Mayús+F10 abre las acciones de la tarjeta; Esc las cierra y el foco vuelve.
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("button", { name: "Mover a…" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Mover a…" })).toHaveCount(0);
  await expect(button("Dos")).toBeFocused();

  // M abre «Mover a»: columna y posición, y el foco vuelve a la tarjeta.
  await page.keyboard.press("m");
  const dialog = page.getByRole("dialog", { name: `Mover ${keys["Dos"]}` });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("radio", { name: /Por hacer/ })).toBeFocused();
  await dialog.getByRole("radio", { name: /En progreso/ }).check();
  await dialog.getByRole("radio", { name: "Abajo" }).check();
  await dialog.getByRole("button", { name: "Mover", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(titlesIn(page, "En progreso")).toHaveText(["Uno", "Dos"]);
  await expect(button("Dos")).toBeFocused();
  await page.keyboard.press("m");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(button("Dos")).toBeFocused();

  // a11y.shortcuts-ignored-in-inputs: en el alta rápida, «m» y Alt+→ son texto y cursor.
  await column(page, "Por hacer").getByRole("button", { name: "Nueva tarea en Por hacer" }).click();
  const title = page.getByLabel("Título de la tarea");
  await title.press("m");
  await title.press("Alt+ArrowRight");
  await title.press("Shift+F10");
  await expect(title).toHaveValue("m");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mover a…" })).toHaveCount(0);
  await title.press("Escape");

  // Ajustes: sin atajos de una tecla, M no hace nada y Alt+flechas siguen; luego, X en su lugar.
  await page.goto("/ajustes/atajos");
  // Desactivar no exige una tecla válida en el campo.
  await page.getByLabel("Tecla para «Mover a»").fill("");
  await page.getByLabel("Activar los atajos de una sola tecla").uncheck();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Atajos guardados en este dispositivo.")).toBeVisible();
  await openBoard(page, url);
  await button("Tres").focus();
  await page.keyboard.press("m");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Alt+ArrowRight");
  await expect(titlesIn(page, "En progreso")).toHaveText(["Tres", "Uno", "Dos"]);

  await page.goto("/ajustes/atajos");
  // Lo guardado en el dispositivo se lee al cargar: hasta entonces, la casilla sale marcada.
  const singleKey = page.getByLabel("Activar los atajos de una sola tecla");
  await expect(singleKey).not.toBeChecked();
  await singleKey.check();
  await page.getByLabel("Tecla para «Mover a»").fill("ñ");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Escribe una letra sin acento o un número.")).toBeVisible();
  await page.getByLabel("Tecla para «Mover a»").fill("x");
  await page.getByRole("button", { name: "Guardar" }).click();
  await openBoard(page, url);
  await button("Tres").focus();
  await page.keyboard.press("m");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("x");
  await expect(page.getByRole("dialog", { name: `Mover ${keys["Tres"]}` })).toBeVisible();
  await page.keyboard.press("Escape");

  // La de la papelera es Supr mientras no se elija otra, y no repite ninguna.
  await page.goto("/ajustes/atajos");
  await page.getByLabel("Tecla para enviar a la papelera").fill("x");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Esa tecla ya se usa en otro atajo. Elige otra.")).toBeVisible();
  await page.getByLabel("Tecla para enviar a la papelera").fill("q");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Atajos guardados en este dispositivo.")).toBeVisible();
  await openBoard(page, url);
  await button("Tres").focus();
  // Supr ya no actúa: abrir «Mover a» después prueba que su turno pasó sin enviar nada.
  await page.keyboard.press("Delete");
  await page.keyboard.press("x");
  await expect(page.getByRole("dialog", { name: `Mover ${keys["Tres"]}` })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "Tres" })).toBeVisible();
  await expect(button("Tres")).toBeFocused();
  // Mantenida pulsada se lleva solo una, aunque el foco pase a la siguiente.
  let sent = 0;
  page.on("request", (request) => {
    if (request.url().includes("tasks.trash")) sent += 1;
  });
  await page.keyboard.down("q");
  await expect(status(page)).toContainText(`${keys["Tres"]} enviada a la papelera`);
  await expect(page.getByRole("link", { name: "Tres" })).toHaveCount(0);
  await expect(button("Uno")).toBeFocused();
  await page.keyboard.down("q");
  await page.keyboard.down("q");
  await page.keyboard.up("q");
  // Un envío de más se vería: se cuenta lo que ha salido, no lo que aún se pinta.
  await page.keyboard.press("x");
  await expect(page.getByRole("dialog", { name: `Mover ${keys["Uno"]}` })).toBeVisible();
  expect(sent).toBe(1);
});
