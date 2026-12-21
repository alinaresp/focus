// auth.sign-in-return-path: tras entrar solo se vuelve a una ruta de la propia web.
import { describe, expect, test } from "bun:test";
import { safeReturnPath } from "./return-path";

describe("safeReturnPath", () => {
  test("una ruta propia se conserva con su consulta", () => {
    expect(safeReturnPath("/w/estudio/ajustes/personas?pestana=invitaciones")).toBe(
      "/w/estudio/ajustes/personas?pestana=invitaciones",
    );
    expect(safeReturnPath("/me")).toBe("/me");
  });

  test("nada que salga de la web ni a la API", () => {
    for (const value of [
      null,
      undefined,
      "",
      "https://malo.test/",
      "//malo.test/x",
      "/\\malo.test",
      "/\t/malo.test",
      "javascript:alert(1)",
      "me",
      "/api/auth/sign-out",
      "/.//malo.test",
      "/%2e//malo.test",
      "/x/..//malo.test",
      "/./\\malo.test",
    ]) {
      expect(safeReturnPath(value)).toBe("/");
    }
  });
});
