// Violaciones de axe (WCAG 2.2 AA y el orden de los títulos) de la página tal como está, como texto
// legible en un fallo.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { settled } from "./motion";

export async function violations(page: Page): Promise<string[]> {
  // Con algo a medio aparecer, el contraste que mide no es el que se ve.
  await settled(page);
  const results = await new AxeBuilder({ page })
    // No es WCAG, pero Lighthouse la cuenta y quien navega por títulos la nota.
    .options({ rules: { "heading-order": { enabled: true } } })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
}
