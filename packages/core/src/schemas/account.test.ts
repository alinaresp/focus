// Esquemas de los formularios de cuenta: la misma regla que el servidor (better-auth.ts).
import { describe, expect, test } from "bun:test";
import {
  accountHandle,
  newPasswordInput,
  passwordResetRequestInput,
  signInInput,
  signUpInput,
  suggestHandle,
} from "./account";

const valid = {
  name: "Ángel Ruiz",
  handle: "angel",
  email: " Angel@Ejemplo.com ",
  password: "lámpara-verde-junto-al-río-7",
};

describe("account forms", () => {
  test("un alta válida normaliza el email", () => {
    const parsed = signUpInput.parse(valid);
    expect(parsed.email).toBe("angel@ejemplo.com");
  });

  test("nombre: sin controles ni marcas de dirección, como en el servidor", () => {
    for (const name of [
      "\u001b[31mRoja",
      "beto\u202Eevil",
      "Dos\nlíneas",
      "a\u200Fb",
      "a\u061Cb",
      "\tAna",
      "Ana\u2028",
    ]) {
      const issue = signUpInput.safeParse({ ...valid, name }).error?.issues[0];
      expect(issue?.path).toEqual(["name"]);
      expect(issue?.message).toBe("invisible");
    }
  });

  test("handle: la forma de CONTEXT", () => {
    for (const ok of ["ana", "a_1", "x".repeat(30)])
      expect(accountHandle.safeParse(ok).success).toBe(true);
    for (const bad of ["an", "Ana", "con-guion", "x".repeat(31), "ana ", "añ0"]) {
      expect(accountHandle.safeParse(bad).success).toBe(false);
    }
  });

  test("la contraseña sigue la política del servidor y dice el motivo", () => {
    const problem = (password: string) =>
      signUpInput
        .safeParse({ ...valid, password })
        .error?.issues.find((i) => i.path[0] === "password")?.message;
    expect(problem("corta")).toBe("too_short");
    expect(problem("Password2024!")).toBe("too_common");
    expect(problem("angel-ejemplo-2026")).toBe("contains_identity");
    expect(problem(valid.password)).toBeUndefined();
  });

  test("nombre: no vacío y hasta 100 caracteres (no unidades UTF-16)", () => {
    expect(signUpInput.safeParse({ ...valid, name: "   " }).success).toBe(false);
    expect(signUpInput.safeParse({ ...valid, name: "😀".repeat(100) }).success).toBe(true);
    expect(signUpInput.safeParse({ ...valid, name: "😀".repeat(101) }).success).toBe(false);
  });

  test("entrar: email válido y contraseña no vacía", () => {
    expect(signInInput.safeParse({ email: "ana@foco.test", password: "x" }).success).toBe(true);
    expect(signInInput.safeParse({ email: "ana", password: "x" }).success).toBe(false);
    expect(signInInput.safeParse({ email: "ana@foco.test", password: "" }).success).toBe(false);
  });

  test("handle sugerido desde el nombre, siempre con la forma válida o vacío", () => {
    expect(suggestHandle("Ángel Ruiz")).toBe("angel_ruiz");
    expect(suggestHandle("  María-José  O'Neil ")).toBe("maria_jose_o_neil");
    expect(suggestHandle("😀")).toBe("");
    const long = suggestHandle("Nombre ".repeat(10));
    expect(long.length).toBeLessThanOrEqual(30);
    expect(accountHandle.safeParse(long).success).toBe(true);
  });

  test("recuperar: email válido; contraseña nueva de 12 a 128 caracteres", () => {
    expect(passwordResetRequestInput.safeParse({ email: "ana@foco.test" }).success).toBe(true);
    expect(passwordResetRequestInput.safeParse({ email: "ana" }).success).toBe(false);
    expect(newPasswordInput.safeParse({ password: "x".repeat(11) }).success).toBe(false);
    expect(newPasswordInput.safeParse({ password: "ñ".repeat(12) }).success).toBe(true);
    expect(newPasswordInput.safeParse({ password: "😀".repeat(128) }).success).toBe(true);
    expect(
      newPasswordInput.safeParse({ password: "😀".repeat(129) }).error?.issues[0]?.message,
    ).toBe("too_long");
    expect(newPasswordInput.safeParse({ password: "corta" }).error?.issues[0]?.message).toBe(
      "too_short",
    );
  });
});
