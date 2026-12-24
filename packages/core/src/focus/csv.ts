// CSV que se abre en una hoja de cálculo (TRD §11). Una celda de texto que empieza como una fórmula
// lleva delante un apóstrofo, que la hoja muestra como texto (adv.csv.formula-injection).
const FORMULA = /^\s*[=+\-@\t\r＝＋－＠]/u;

/** Una celda de texto, siempre entre comillas: así una coma, un punto y coma, unas comillas o un
 * salto de línea del título no abren otra celda, sea cual sea el separador de la hoja. */
export function textCell(value: string): string {
  const safe = FORMULA.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export const csvRow = (cells: readonly string[]): string => `${cells.join(",")}\r\n`;
