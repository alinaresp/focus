// Contraste de los tokens (a11y.contrast-tokens). Lee los colores y los pares de
// docs/DESIGN-SYSTEM.md, que manda, y comprueba:
//   1. que apps/web/src/styles/tokens.css tiene exactamente esos colores, en claro y en oscuro;
//   2. que cada par llega a su umbral de WCAG en los dos temas;
//   3. que la razón escrita en el documento es la calculada (redondeada a dos decimales).
// Uso: bun run check-contrast. Sale con 1 y lista los problemas si hay alguno.
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Mode = "light" | "dark";
type Palette = Record<Mode, Map<string, string>>;

const MODES: readonly Mode[] = ["light", "dark"];

/** Un color de la tabla: `#RRGGBB` o `#RRGGBB al N %` (translúcido, como la capa de diálogos). */
function parseDocColor(cell: string): string[] {
  return [...cell.matchAll(/`(#[0-9A-Fa-f]{6})`(?: al (\d+) %)?/g)].map(([, hex, percent]) => {
    if (percent === undefined) return hex!.toLowerCase();
    const [r, g, b] = [1, 3, 5].map((offset) =>
      Number.parseInt(hex!.slice(offset, offset + 2), 16),
    );
    return `rgb(${r} ${g} ${b} / ${Number(percent) / 100})`;
  });
}

const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

function section(markdown: string, start: string, end: string): string {
  const from = markdown.indexOf(start);
  const to = markdown.indexOf(end, from + start.length);
  if (from === -1 || to === -1) throw new Error(`no encuentro la sección «${start}»`);
  return markdown.slice(from, to);
}

export function parseDocPalette(markdown: string): Palette {
  const palette: Palette = { light: new Map(), dark: new Map() };
  for (const line of section(markdown, "## 2. Color", "### Contraste verificado").split("\n")) {
    if (!line.startsWith("| `--color-")) continue;
    const [names, , light, dark] = cellsOf(line);
    const tokens = [...(names ?? "").matchAll(/`(--color-[a-z-]+)`/g)].map((match) => match[1]!);
    const lights = parseDocColor(light ?? "");
    const darks = parseDocColor(dark ?? "");
    if (lights.length !== tokens.length || darks.length !== tokens.length) {
      throw new Error(`fila de color mal formada: ${line}`);
    }
    tokens.forEach((token, index) => {
      palette.light.set(token, lights[index]!);
      palette.dark.set(token, darks[index]!);
    });
  }
  return palette;
}

export interface Pair {
  foreground: string;
  background: string;
  threshold: number;
  documented: Record<Mode, number>;
}

/** Número de la tabla con coma decimal; una celda vacía o que no es un número es un error. */
function number(text: string): number {
  const value = Number(text.trim().replace(",", "."));
  if (text.trim() === "" || !Number.isFinite(value)) throw new Error(`número no válido: «${text}»`);
  return value;
}

export function parseDocPairs(markdown: string): Pair[] {
  const pairs: Pair[] = [];
  const table = section(markdown, "### Contraste verificado", "### Roles semánticos");
  for (const line of table.split("\n")) {
    if (!line.startsWith("|") || line.startsWith("| Par") || line.startsWith("|---")) continue;
    const [pair, threshold, light, dark] = cellsOf(line);
    const [foreground, backgrounds] = (pair ?? "").split(" / ");
    if (foreground === undefined || backgrounds === undefined) {
      throw new Error(`par mal formado: ${line}`);
    }
    const names = backgrounds.replace(/\s*\(.*\)$/, "").split(" · ");
    const lights = (light ?? "").split(" · ");
    const darks = (dark ?? "").split(" · ");
    if (lights.length !== names.length || darks.length !== names.length) {
      throw new Error(`par con valores que no cuadran: ${line}`);
    }
    names.forEach((background, index) => {
      pairs.push({
        foreground: `--color-${foreground.trim()}`,
        background: `--color-${background.trim()}`,
        threshold: number(threshold ?? ""),
        documented: { light: number(lights[index]!), dark: number(darks[index]!) },
      });
    });
  }
  return pairs;
}

/** Colores de tokens.css: los de `@theme` (claro) y los de `.dark` (oscuro). */
export function parseTokensCss(source: string): Palette {
  // Sin comentarios: una declaración comentada no es la que ve el navegador.
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const block = (selector: RegExp) => {
    // Un solo bloque de cada tema: un segundo podría redefinir un color sin que se comprobase.
    const found = [...css.matchAll(new RegExp(selector.source, "g"))];
    if (found.length !== 1) {
      throw new Error(
        `tokens.css debe tener un solo bloque ${selector.source} (tiene ${found.length})`,
      );
    }
    const match = found[0]!;
    const start = match.index + match[0].length;
    return css.slice(start, css.indexOf("}", start));
  };
  const read = (body: string) =>
    new Map(
      [...body.matchAll(/(--color-[a-z-]+):\s*([^;]+);/g)].map(([, name, value]) => [
        name!,
        value!.trim().toLowerCase(),
      ]),
    );
  return {
    // Cualquier `@theme` cuenta, con el modificador que sea (`static`, `inline`…).
    light: read(block(/@theme\b[^{;]*\{/)),
    dark: read(block(/(?:^|[\n;}])\s*\.dark\s*\{/)),
  };
}

function luminance(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return Number.NaN;
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

export function checkContrast(designSystem: string, tokensCss: string): string[] {
  const problems: string[] = [];
  const doc = parseDocPalette(designSystem);
  const css = parseTokensCss(tokensCss);
  for (const mode of MODES) {
    for (const [token, value] of doc[mode]) {
      const actual = css[mode].get(token);
      if (actual !== value) {
        problems.push(
          `${mode}: ${token} es ${actual ?? "(falta)"} en tokens.css y ${value} en el documento`,
        );
      }
    }
    for (const token of css[mode].keys()) {
      if (!doc[mode].has(token)) problems.push(`${mode}: ${token} no está en el sistema de diseño`);
    }
  }
  for (const pair of parseDocPairs(designSystem)) {
    for (const mode of MODES) {
      const foreground = doc[mode].get(pair.foreground);
      const background = doc[mode].get(pair.background);
      const label = `${mode}: ${pair.foreground} sobre ${pair.background}`;
      if (foreground === undefined || background === undefined) {
        problems.push(`${label}: token desconocido`);
        continue;
      }
      const ratio = contrast(foreground, background);
      if (!Number.isFinite(ratio)) {
        problems.push(`${label}: no se puede calcular (solo colores #RRGGBB opacos)`);
        continue;
      }
      if (ratio < pair.threshold) {
        problems.push(`${label}: ${ratio.toFixed(2)} por debajo de ${pair.threshold}`);
      }
      if (Math.abs(ratio - pair.documented[mode]) > 0.005 + Number.EPSILON) {
        problems.push(
          `${label}: el documento dice ${pair.documented[mode]} y da ${ratio.toFixed(2)}`,
        );
      }
    }
  }
  return problems;
}

if (import.meta.main) {
  const repo = join(import.meta.dir, "..");
  const problems = checkContrast(
    readFileSync(join(repo, "docs", "DESIGN-SYSTEM.md"), "utf8"),
    readFileSync(join(repo, "apps", "web", "src", "styles", "tokens.css"), "utf8"),
  );
  if (problems.length > 0) {
    console.error(
      `Contraste: ${problems.length} problema(s)\n${problems.map((p) => `  - ${p}`).join("\n")}`,
    );
    process.exit(1);
  }
  console.log("Contraste: todos los pares cumplen en claro y en oscuro.");
}
