// Medidas de una pantalla de móvil (DESIGN-SYSTEM §5 y §6): zonas táctiles y desbordamiento.
import type { Page } from "@playwright/test";

export const MIN_TARGET = 44;

/** Los controles visibles con una zona táctil menor de 44 × 44 px. Quedan exentos los enlaces dentro de
 * una frase (WCAG 2.5.8) y lo que solo existe para lectores de pantalla. */
export const smallTargets = (page: Page): Promise<string[]> =>
  page.evaluate((min) => {
    const controls = document.querySelectorAll<HTMLElement>(
      "a[href], button, input, select, textarea, summary, [role=button]",
    );
    const modal = document.querySelector("dialog:modal");
    const small: string[] = [];
    for (const control of controls) {
      if (modal !== null && !modal.contains(control)) continue;
      if (!control.checkVisibility({ visibilityProperty: true })) continue;
      if (control.closest("p, .markdown") !== null && control.matches("a")) continue;
      // La zona de un campo con etiqueta alrededor es la de la etiqueta; la de un enlace que cubre su
      // tarjeta, la de la tarjeta.
      const covers = getComputedStyle(control, "::after").position === "absolute";
      const area =
        control.closest("label") ?? (covers ? (control.closest("article") ?? control) : control);
      const { width, height } = area.getBoundingClientRect();
      if (width <= 1 || height <= 1) continue;
      if (width < min - 0.5 || height < min - 0.5) {
        const name = control.getAttribute("aria-label") ?? control.textContent;
        small.push(
          `${control.tagName.toLowerCase()} «${name.trim()}» ${Math.round(width)}×${Math.round(height)}`,
        );
      }
    }
    return small;
  }, MIN_TARGET);

/** Cuánto se sale la página por la derecha, en px: 0 si no hay scroll horizontal. */
export const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const root = document.documentElement;
    return Math.max(root.scrollWidth, document.body.scrollWidth) - root.clientWidth;
  });
