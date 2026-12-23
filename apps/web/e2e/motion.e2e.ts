// Movimiento y tema (DESIGN-SYSTEM §2 y §8). Sin preferencia, los cambios se animan en 150–300 ms y solo
// con transform, opacidad y color; con movimiento reducido, solo opacidad y en 100 ms o menos.
// a11y.contrast-tokens: los pares del documento, con los colores que pinta el navegador en cada tema.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { contrast, parseDocPairs } from "../../../scripts/check-contrast";
import { setUpBoard } from "./support/board";
import { type Motion, recorded, recordMotion, settled } from "./support/motion";
import { expect, test } from "./support/test";

/** Abre y cierra un menú, un diálogo, el panel de la tarea y un aviso; devuelve lo que se ha movido. */
async function tour(page: Page, url: string, key: string): Promise<Record<string, Motion[]>> {
  const steps: Record<string, Motion[]> = {};
  const step = async (name: string, act: () => Promise<void>) => {
    await recorded(page);
    await act();
    await settled(page);
    steps[name] = await recorded(page);
  };
  await page.goto(url);
  await settled(page);
  const actions = page.getByRole("button", { name: `Acciones de ${key}` }).first();
  const dialog = page.getByRole("dialog");
  await step("menú", () => actions.click());
  await step("abrir diálogo", async () => {
    await page.getByRole("button", { name: "Mover a…" }).click();
    await expect(dialog).toBeVisible();
  });
  await step("cerrar diálogo con Escape", async () => {
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
  await actions.click();
  await page.getByRole("button", { name: "Mover a…" }).click();
  await settled(page);
  await step("cerrar diálogo con Cancelar", async () => {
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(dialog).toHaveCount(0);
  });
  await step("abrir panel", async () => {
    await page.getByRole("link", { name: /^Un título largo/ }).click();
    await expect(dialog).toBeVisible();
  });
  await step("pasar a otra tarea", async () => {
    await dialog.getByRole("link", { name: "Hija" }).click();
    await expect(dialog.getByRole("heading", { name: "Hija" })).toBeVisible();
  });
  await step("cerrar panel", async () => {
    await dialog.getByRole("button", { name: "Volver al tablero" }).click();
    await expect(dialog).toHaveCount(0);
  });
  await step("aviso", async () => {
    await actions.click();
    await page.getByRole("button", { name: "Enviar a la papelera" }).click();
    await expect(page.locator("output li")).toBeVisible();
  });
  await step("cerrar aviso", async () => {
    await page.locator("output li").getByRole("button", { name: "Deshacer" }).click();
    await expect(page.locator("output li").filter({ hasText: "papelera" })).toHaveCount(0);
  });
  // El aviso se va sin esperar a que la tarea vuelva.
  await expect(actions).toBeVisible();
  // Lo que hace de salida no se queda en la página.
  await expect(page.locator("[data-exit]")).toHaveCount(0);
  return steps;
}

test("los cambios se animan, y con movimiento reducido solo cambia la opacidad", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const { url, task } = await setUpBoard(page, "lidia@foco.test", "LID");
  await recordMotion(page);
  const allowed = new Set([
    "transform",
    "opacity",
    "color",
    "backgroundColor",
    "borderTopColor",
    "borderRightColor",
    "borderBottomColor",
    "borderLeftColor",
    "outlineColor",
    "textDecorationColor",
  ]);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  const full = await tour(page, url, task.key);
  for (const [name, motions] of Object.entries(full)) {
    if (name !== "pasar a otra tarea") {
      expect(motions.length, `${name}: aparece de golpe`).toBeGreaterThan(0);
    }
    for (const { what, properties, duration } of motions) {
      const label = `${name}: ${what}`;
      expect(duration, label).toBeGreaterThanOrEqual(150);
      expect(duration, label).toBeLessThanOrEqual(300);
      expect(
        properties.filter((property) => !allowed.has(property)),
        label,
      ).toEqual([]);
    }
  }
  // De una tarea a otra, el panel sigue en su sitio.
  expect(full["pasar a otra tarea"]!.filter((m) => m.properties.includes("transform"))).toEqual([]);
  // Un diálogo entra en 200 ms y sale en 150, se cierre como se cierre.
  const slides = (name: string) =>
    full[name]!.filter((m) => m.properties.includes("transform")).map((m) => m.duration);
  for (const what of ["diálogo", "panel"]) expect(slides(`abrir ${what}`)).toContain(200);
  for (const what of ["diálogo con Escape", "diálogo con Cancelar", "panel"]) {
    expect(slides(`cerrar ${what}`), what).toContain(150);
  }
  for (const what of ["aviso", "cerrar aviso"]) expect(slides(what), what).toContain(200);

  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [name, motions] of Object.entries(await tour(page, url, task.key))) {
    for (const { what, properties, duration } of motions) {
      const label = `${name} con movimiento reducido: ${what}`;
      expect(properties, label).toEqual(["opacity"]);
      expect(duration, label).toBeLessThanOrEqual(100);
    }
  }
});

for (const scheme of ["light", "dark"] as const) {
  test(`a11y.contrast-tokens: los pares del documento en pantalla (${scheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/entrar");
    await expect(page.locator("html")).toHaveClass(new RegExp(scheme));
    const pairs = parseDocPairs(
      readFileSync(join(import.meta.dirname, "../../../docs/DESIGN-SYSTEM.md"), "utf8"),
    );
    const painted = await page.evaluate(
      (names) => {
        const probe = document.createElement("span");
        document.body.append(probe);
        const colors = names.map((name) => {
          probe.style.backgroundColor = `var(${name})`;
          return getComputedStyle(probe).backgroundColor;
        });
        probe.remove();
        const field = document.querySelector("main input")!;
        return {
          colors,
          border: getComputedStyle(field).borderTopColor,
          card: getComputedStyle(document.body).backgroundColor,
          scheme: getComputedStyle(document.documentElement).colorScheme,
        };
      },
      [...new Set(pairs.flatMap((pair) => [pair.foreground, pair.background]))],
    );
    const names = [...new Set(pairs.flatMap((pair) => [pair.foreground, pair.background]))];
    const hex = (rgb: string) =>
      `#${rgb
        .match(/\d+/g)!
        .slice(0, 3)
        .map((n) => Number(n).toString(16).padStart(2, "0"))
        .join("")}`;
    const color = new Map(names.map((name, index) => [name, hex(painted.colors[index]!)]));
    expect(pairs.length).toBeGreaterThan(20);
    for (const { foreground, background, threshold, documented } of pairs) {
      const ratio = contrast(color.get(foreground)!, color.get(background)!);
      expect(ratio, `${foreground} sobre ${background}`).toBeGreaterThanOrEqual(threshold);
      expect(ratio, `${foreground} sobre ${background}`).toBeCloseTo(documented[scheme], 1);
    }
    // Un control de verdad: su borde, y el contorno al llegar con el teclado, a 3:1 del fondo.
    expect(painted.scheme).toBe(scheme);
    expect(contrast(hex(painted.border), hex(painted.card))).toBeGreaterThanOrEqual(3);
    await page.keyboard.press("Tab");
    const ring = await page.evaluate(() => {
      const style = getComputedStyle(document.activeElement!);
      return { color: style.outlineColor, width: style.outlineWidth, line: style.outlineStyle };
    });
    expect(ring).toMatchObject({ width: "2px", line: "solid" });
    expect(contrast(hex(ring.color), hex(painted.card))).toBeGreaterThanOrEqual(3);
  });
}
