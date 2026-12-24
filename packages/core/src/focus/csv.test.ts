import { describe, expect, test } from "bun:test";
import { csvRow, textCell } from "./csv";

describe("adv.csv.formula-injection", () => {
  test("lo que una hoja leería como fórmula va con apóstrofo", () => {
    const formulas = [
      '=HYPERLINK("https://malo.test","ver")',
      "+1+1",
      "-2+3",
      "@SUM(A1)",
      "\t=1+1",
      "\r=1+1",
      "  =1+1",
      "\u00a0=1+1",
      "＝1+1",
    ];
    for (const formula of formulas) expect(textCell(formula).startsWith(`"'`)).toBe(true);
  });

  test("nada de un título abre otra celda ni otra fila", () => {
    expect(textCell('a";=1+1;"b')).toBe('"a"";=1+1;""b"');
    expect(csvRow([textCell("uno,dos"), textCell("tres\r\n=1")])).toBe(
      '"uno,dos","tres\r\n=1"\r\n',
    );
  });

  test("un título normal queda igual", () => {
    for (const title of ["Portada", "50 % = medio", "3-2-1", "correo@foco.test"]) {
      expect(textCell(title)).toBe(`"${title}"`);
    }
  });
});
