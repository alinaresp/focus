// a11y.contrast-tokens: el script de contraste acepta los tokens reales y rechaza un par por
// debajo del umbral, un token que no coincide con el documento, un color suelto en tokens.css y
// una razón documentada que no es la calculada.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkContrast, contrast, parseDocPairs } from "./check-contrast";

const repo = join(import.meta.dir, "..");
const designSystem = readFileSync(join(repo, "docs", "DESIGN-SYSTEM.md"), "utf8");
const tokens = readFileSync(join(repo, "apps", "web", "src", "styles", "tokens.css"), "utf8");

describe("a11y.contrast-tokens", () => {
  test("los tokens del repo cumplen todos los pares en claro y en oscuro", () => {
    expect(checkContrast(designSystem, tokens)).toEqual([]);
  });

  test("recorre todos los pares del documento", () => {
    // 18 filas de la tabla, varias con dos o tres fondos: 37 pares por tema.
    expect(parseDocPairs(designSystem)).toHaveLength(37);
  });

  test("la fórmula de WCAG: blanco sobre negro da 21 y un color sobre sí mismo, 1", () => {
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrast("#0f766e", "#0f766e")).toBe(1);
  });

  test("un primario más claro (texto blanco a 3,74:1) falla en el documento", () => {
    const doc = designSystem.replace(
      "| `--color-primary` | Botón primario, selección, iconos activos | `#0F766E`",
      "| `--color-primary` | Botón primario, selección, iconos activos | `#0D9488`",
    );
    const problems = checkContrast(
      doc,
      tokens.replace("--color-primary: #0f766e;", "--color-primary: #0d9488;"),
    );
    expect(
      problems.some(
        (p) => p.includes("--color-on-primary sobre --color-primary") && p.includes("por debajo"),
      ),
    ).toBe(true);
  });

  test("un token de tokens.css distinto del documento falla", () => {
    const problems = checkContrast(
      designSystem,
      tokens.replace("--color-link: #5eead4;", "--color-link: #2dd4bf;"),
    );
    expect(problems).toContain(
      "dark: --color-link es #2dd4bf en tokens.css y #5eead4 en el documento",
    );
  });

  test("un color suelto en tokens.css falla", () => {
    const problems = checkContrast(
      designSystem,
      tokens.replace("@theme static {", "@theme static {\n  --color-rosa: #ff00ff;"),
    );
    expect(problems).toContain("light: --color-rosa no está en el sistema de diseño");
  });

  test("la capa translúcida conserva su color: otro color a la misma opacidad no coincide", () => {
    const doc = designSystem.replace("`#000000` al 50 %", "`#134E4A` al 50 %");
    expect(doc).not.toBe(designSystem);
    expect(checkContrast(doc, tokens)).toContain(
      "light: --color-overlay es rgb(0 0 0 / 0.5) en tokens.css y rgb(19 78 74 / 0.5) en el documento",
    );
  });

  test("un umbral vacío o que no es un número es un error, no un par que pasa", () => {
    for (const bad of ["", "cuatro"]) {
      const doc = designSystem.replace(
        "| on-focus / focus | 4,5 |",
        `| on-focus / focus | ${bad} |`,
      );
      expect(() => checkContrast(doc, tokens)).toThrow("número no válido");
    }
  });

  test("una declaración comentada no cuenta: vale la que ve el navegador", () => {
    const css = tokens.replace(
      "  --color-primary: #0f766e;",
      "  --color-primary: #0d9488;\n  /* --color-primary: #0f766e; */",
    );
    expect(checkContrast(designSystem, css)).toContain(
      "light: --color-primary es #0d9488 en tokens.css y #0f766e en el documento",
    );
  });

  test("un par con la capa translúcida no pasa sin comprobarse", () => {
    const doc = designSystem.replace(
      "| on-focus / focus | 4,5 | 5,40 | 8,49 |",
      "| on-focus / focus | 4,5 | 5,40 | 8,49 |\n| foreground / overlay | 4,5 | 1 | 1 |",
    );
    expect(checkContrast(doc, tokens)).toContain(
      "light: --color-foreground sobre --color-overlay: no se puede calcular (solo colores #RRGGBB opacos)",
    );
  });

  test("un segundo bloque de tema en tokens.css es un error (podría redefinir un color)", () => {
    for (const extra of [
      "\n@theme static {\n  --color-primary: #0d9488;\n}\n",
      "\n@theme inline {\n  --color-primary: #0d9488;\n}\n",
      "\n@theme inline reference{--color-primary: #0d9488;}\n",
      "\n.dark {\n  --color-link: #2dd4bf;\n}\n",
      "\n  .dark {\n  --color-link: #2dd4bf;\n}\n",
      "\n\t.dark{--color-link: #2dd4bf;}\n",
    ]) {
      expect(() => checkContrast(designSystem, tokens + extra)).toThrow("un solo bloque");
    }
  });

  test("una razón documentada que no es la calculada falla", () => {
    const doc = designSystem.replace(
      "| on-focus / focus | 4,5 | 5,40 | 8,49 |",
      "| on-focus / focus | 4,5 | 6,40 | 8,49 |",
    );
    expect(doc).not.toBe(designSystem);
    const problems = checkContrast(doc, tokens);
    expect(problems.some((p) => p.includes("el documento dice 6.4"))).toBe(true);
  });
});
