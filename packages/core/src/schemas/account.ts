// Formularios de cuenta (FLUJO §1): la misma forma que valida el servidor, para que la web avise
// antes de enviar. Solo Zod y la política de contraseñas, sin nada de servidor: la web lo importa
// en el navegador por `@foco/core/account-forms`.
import { z } from "zod";
import { checkPassword, type PasswordProblem } from "../auth/password-policy";

/** Forma del handle (CONTEXT): minúsculas, dígitos y guion bajo, de 3 a 30. */
export const HANDLE_PATTERN = /^[a-z0-9_]{3,30}$/;
export const HANDLE_MAX = 30;
export const accountHandle = z.string().regex(HANDLE_PATTERN);

/** El nombre viaja en la cookie de sesión cacheada: límite en caracteres, no en unidades UTF-16. */
export const ACCOUNT_NAME_MAX = 100;
export const accountName = z
  .string()
  .trim()
  .min(1)
  .refine((value) => [...value].length <= ACCOUNT_NAME_MAX);

export const accountEmail = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const signUpInput = z
  .object({
    name: accountName,
    handle: accountHandle,
    email: accountEmail,
    password: z.string(),
  })
  .superRefine((value, ctx) => {
    const problem = checkPassword(value.password, { email: value.email, handle: value.handle });
    if (problem !== null) {
      ctx.addIssue({ code: "custom", path: ["password"], message: problem });
    }
  });
export type SignUpInput = z.output<typeof signUpInput>;

export const signInInput = z.object({ email: accountEmail, password: z.string().min(1) });
export type SignInInput = z.output<typeof signInInput>;

export type { PasswordProblem };

/** Handle sugerido a partir del nombre: sin acentos, en minúsculas y con `_` entre palabras. */
export function suggestHandle(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, HANDLE_MAX)
    .replace(/_+$/, "");
}
