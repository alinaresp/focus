// Foco en la web (FLUJO §12): una sola sesión compartida por todas las pestañas, el tiempo del
// servidor aunque el equipo tenga otra hora (adv.pomodoro.clock-skew-client), el aviso único al llegar
// a cero, los ajustes, las estadísticas y su CSV.
import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { linkFromMailbox, signUp } from "./support/account";
import { mutate, query } from "./support/api";
import { violations } from "./support/axe";
import { setUpBoard } from "./support/board";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

interface Status {
  session: { plannedMinutes: number; elapsedMs: number } | null;
}

const counter = (page: Page) => page.getByTestId("contador");
const seconds = (text: string) => text.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);

/** Cuánto se aparta lo que muestra `page` de lo que dice el servidor, en segundos. */
async function drift(page: Page): Promise<number> {
  const { session } = await query<Status>(page, "focus.status");
  const shown = seconds((await counter(page).textContent()) ?? "");
  return Math.abs(shown - (session!.plannedMinutes * 60 - session!.elapsedMs / 1000));
}

async function check(page: Page, where: string) {
  expect(await violations(page), where).toEqual([]);
  expect(await textOutsideCatalog(page), where).toEqual([]);
}

test("una sesión de foco compartida: iniciar, pausar, detener, descansar y terminar sola", async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  const notices: string[] = [];
  await context.exposeFunction("focoNotice", (title: string) => void notices.push(title));
  await context.addInitScript(() => {
    // Como Chrome en Android: con permiso, pero solo desde un service worker.
    class Refused {
      static permission = "granted";
      constructor() {
        throw new TypeError("Illegal constructor");
      }
    }
    Object.defineProperty(globalThis, "Notification", { value: Refused });
    ServiceWorkerRegistration.prototype.showNotification = (title) =>
      (globalThis as unknown as { focoNotice(title: string): Promise<void> }).focoNotice(title);
  });
  const { task, url, workspaceId } = await setUpBoard(page, "elena@foco.test", "ELE");
  // La otra pestaña es la de un equipo con el reloj una hora adelantado.
  const other = await context.newPage();
  await other.addInitScript(() => {
    const real = Date.now.bind(Date);
    const page = globalThis as typeof globalThis & { focoSkew?: number };
    Date.now = () => real() + (page.focoSkew ?? 3_600_000);
  });
  await page.goto(url);
  await other.goto("/foco");
  const card = page.getByRole("article").filter({ hasText: task.key });
  const widget = page.getByRole("region", { name: "Sesión en curso" });
  const start = other.getByRole("button", { name: "Iniciar foco" });

  await test.step("una tarea que no existe se dice y no inicia nada", async () => {
    await other.getByLabel("Tarea (opcional)").fill("ELE-999");
    await start.click();
    await expect(other.getByText("No existe esa tarea o no puedes verla.")).toBeVisible();
    await other.getByLabel("Minutos").fill("0");
    await start.click();
    await expect(other.getByText("Escribe un número de 1 a 180.")).toBeVisible();
    await check(other, "/foco sin sesión");
  });

  await test.step("al iniciarla aparece en el tablero, con el tiempo del servidor", async () => {
    await other.getByLabel("Tarea (opcional)").fill(task.key);
    await other.getByLabel("Minutos").fill("50");
    await start.click();
    await expect(counter(other)).toHaveText(/^(50:00|49:5\d)$/);
    await expect(card.getByText("En foco")).toBeVisible();
    await expect(widget).toContainText(task.key);
    await other.waitForTimeout(3_000);
    expect(await drift(other)).toBeLessThan(1.5);
    // La hora del equipo cambia a media sesión: el contador no se entera.
    await other.evaluate(() => Object.assign(globalThis, { focoSkew: -3_600_000 }));
    await other.waitForTimeout(1_500);
    expect(await drift(other)).toBeLessThan(1.5);
    await check(other, "/foco en marcha");
    await check(page, "tablero con foco");
  });

  await test.step("pausar en una y reanudar en la otra", async () => {
    await widget.getByRole("button", { name: "Pausar" }).click();
    await expect(other.getByRole("button", { name: "Reanudar" })).toBeVisible();
    await expect(card.getByText("En pausa")).toBeVisible();
    const paused = await counter(other).textContent();
    await other.waitForTimeout(2_000);
    expect(await counter(other).textContent()).toBe(paused);
    await other.getByRole("button", { name: "Reanudar" }).click();
    await expect(widget.getByRole("button", { name: "Pausar" })).toBeVisible();
    expect(await drift(other)).toBeLessThan(1.5);
  });

  await test.step("si otro cambia el título de la tarea, /foco lo sigue", async () => {
    await mutate(page, "tasks.update", { taskId: task.taskId, changes: { title: "Otro título" } });
    await expect(other.getByRole("link", { name: `${task.key} Otro título` })).toBeVisible();
  });

  await test.step("detener propone el descanso; saltarlo vuelve al principio", async () => {
    await other.getByRole("button", { name: "Detener" }).click();
    await expect(other.getByRole("heading", { name: "Toca descansar" })).toBeVisible();
    await expect(card.getByText("En foco")).toHaveCount(0);
    await check(other, "/foco con la propuesta de descanso");
    await other.getByRole("button", { name: "Iniciar descanso" }).click();
    await expect(counter(other)).toHaveText(/^(05:00|04:5\d)$/);
    await expect(widget).toContainText("Descanso");
    await other.getByRole("button", { name: "Saltar" }).click();
    await expect(start).toBeVisible();
    await expect(widget).toHaveCount(0);
  });

  await test.step("descartar no cuenta como foco", async () => {
    await start.click();
    await other.getByRole("button", { name: "Descartar sesión" }).click();
    await expect(start).toBeVisible();
    await expect(other.getByText(/^Hoy: .* 1 foco$/)).toBeVisible();
  });

  await test.step("los ajustes valen desde la siguiente sesión", async () => {
    await page.goto("/ajustes/foco");
    await page.getByLabel("Minutos de foco").fill("0");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText("Escribe un número de 1 a 180.")).toBeVisible();
    await expect(page.getByLabel("Minutos de foco")).toBeFocused();
    await page.getByLabel("Minutos de foco").fill("1");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText("Ajustes guardados.")).toBeVisible();
    // Solo viaja lo que se cambió: otra pestaña pudo guardar lo demás.
    await page.getByLabel("Focos antes del descanso largo").fill("3");
    const sent = page.waitForRequest(/focus\.updateSettings/);
    await page.getByRole("button", { name: "Guardar" }).click();
    expect((await sent).postData()).toContain('{"longBreakEvery":3}');
    await expect(page.getByText("Ajustes guardados.")).toBeVisible();
    await check(page, "/ajustes/foco");
  });

  await test.step("desde la tarea; al llegar a cero se cierra sola y avisa una vez", async () => {
    await page.goto(`/t/${task.key}`);
    await other.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.getByRole("button", { name: "Iniciar foco" }).click();
    await expect(page.getByRole("link", { name: "Ver la sesión" })).toBeVisible();
    await expect(counter(other)).toHaveText(/^(01:00|00:5\d)$/);
    // Empezó en otra pestaña: aquí el foco del teclado no se mueve.
    await expect(other.getByRole("region", { name: "Sesión de foco" })).not.toBeFocused();
    await expect(other.getByRole("heading", { name: "Toca descansar" })).toBeVisible({
      timeout: 75_000,
    });
    const toast = page.getByText("Has terminado el foco. Toca un descanso de 5 min.");
    await expect(toast).toBeVisible();
    await expect.poll(() => notices).toEqual(["Has terminado el foco."]);
    await expect(page.getByText("Tiempo dedicado: 1 min")).toBeVisible();
    await page.waitForTimeout(1_000);
    expect(notices).toHaveLength(1);
  });

  await test.step("«Foco de hoy» en Mis tareas y las estadísticas con su CSV", async () => {
    await page.goto("/me");
    const today = page.getByRole("region", { name: "Foco de hoy" });
    await expect(today.getByRole("link")).toContainText(task.key);
    await expect(today).toContainText("1 min");
    await check(page, "/me con foco de hoy");

    await page.goto("/foco/estadisticas");
    await expect(page.getByText(/^Total: 1 min · 2 focos$/)).toBeVisible();
    await expect(page.getByRole("img", { name: /^Tiempo de foco por día/ })).toBeVisible();
    await page.getByText("Ver los días en una tabla").click();
    await expect(page.getByRole("table").first().getByRole("row")).toHaveCount(8);
    await check(page, "/foco/estadisticas");

    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar CSV" }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/\.csv$/);
    const csv = await readFile(await download.path(), "utf8");
    expect(csv.startsWith("\uFEFFfecha,")).toBe(true);
    expect(csv.trim().split("\n")).toHaveLength(3);
    expect(csv).toContain(task.key);

    await page.getByLabel("Workspace", { exact: true }).selectOption(workspaceId);
    await page.getByLabel("Clave de la tarea").fill("ELE-999");
    await page.getByRole("button", { name: "Aplicar" }).click();
    await expect(page.getByText(/^No existe ese workspace o esa tarea/)).toBeVisible();
    await page.goBack();
    await expect(page.getByText(/^Total: 1 min · 2 focos$/)).toBeVisible();
    await expect(page.getByLabel("Clave de la tarea")).toHaveValue("");
    await page.goto("/foco/estadisticas?desde=2027-02-01&hasta=2027-01-01");
    await expect(page.getByText(/^Revisa las fechas/)).toBeVisible();
  });
});

test("una cuenta sin workspace también tiene su foco", async ({ page }) => {
  await signUp(page, "bruno@foco.test");
  await page.goto(await linkFromMailbox(page, "bruno@foco.test", "/verificar?token="));
  await page.getByRole("button", { name: "Confirmar mi email" }).click();
  await page.waitForURL("**/w/nuevo");
  await page.setViewportSize({ width: 375, height: 740 });
  let down = true;
  await page.route(/focus\.status/, (route) => (down ? route.abort() : route.continue()));
  await page.goto("/foco");
  await expect(page.getByText("No se ha podido cargar tu sesión de foco.")).toBeVisible();
  await check(page, "/foco sin poder cargar");
  down = false;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await page.getByRole("button", { name: "Iniciar foco" }).click();
  await expect(counter(page)).toHaveText(/^(25:00|24:5\d)$/);
  await check(page, "/foco en móvil sin workspace");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(counter(page)).toBeVisible();
  await page.getByRole("button", { name: "Detener" }).click();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await expect(page.getByRole("button", { name: "Iniciar foco" })).toBeVisible();
  await page.goto("/foco/estadisticas");
  await expect(page.getByText(/^Total: menos de 1 min · 1 foco$/)).toBeVisible();
  await page.goto("/ajustes/foco");
  await expect(page.getByLabel("Minutos de foco")).toHaveValue("25");
});
