// Formularios de cuenta (FLUJO §1): la misma forma que valida el servidor, para que la web avise
// antes de enviar. Solo Zod y la política de contraseñas, sin nada de servidor: la web lo importa
// en el navegador por `@foco/core/account-forms`.
import { hasControlOrDirection } from "./text";
import { z } from "zod";
import {
  checkPassword,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type PasswordProblem,
} from "../auth/password-policy";

/** Forma del handle (CONTEXT): minúsculas, dígitos y guion bajo, de 3 a 30. */
/** Cabecera con la que el formulario de alta propone la prueba del alta (D31): la misma en cada
 * envío del formulario, para que dos respuestas solapadas dejen la misma cookie. */
export const SIGNUP_PROOF_HEADER = "x-foco-signup-proof";
/** 32 bytes aleatorios en base64url, como las pruebas que genera el servidor. */
export const SIGNUP_PROOF_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Una prueba nueva para proponer en el alta; vale en el navegador y en el servidor. */
export function newSignupProof(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export const HANDLE_PATTERN = /^[a-z0-9_]{3,30}$/;
export const HANDLE_MAX = 30;
export const accountHandle = z.string().regex(HANDLE_PATTERN);

/** El nombre viaja en la cookie de sesión cacheada: límite en caracteres, no en unidades UTF-16.
 * Sin controles ni marcas de dirección, como el de un workspace. */
export const ACCOUNT_NAME_MAX = 100;
export const accountName = z
  .string()
  // Antes de recortar: un tabulador o un separador de línea en un extremo tampoco vale (como en
  // el servidor, que mira el valor tal cual).
  .refine((value) => !hasControlOrDirection(value), { message: "invisible" })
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

/** Pedir el enlace de recuperación. */
export const passwordResetRequestInput = z.object({ email: accountEmail });
export type PasswordResetRequestInput = z.output<typeof passwordResetRequestInput>;

/** Contraseña nueva desde el enlace: la longitud aquí; el resto de la política, en el servidor,
 * que conoce el email y el handle de la cuenta. */
export const newPasswordInput = z.object({
  password: z
    .string()
    .refine((value) => [...value].length >= PASSWORD_MIN_LENGTH, { message: "too_short" })
    .refine((value) => [...value].length <= PASSWORD_MAX_LENGTH, { message: "too_long" }),
});
export type NewPasswordInput = z.output<typeof newPasswordInput>;

/** Los datos de la propia cuenta, en sus ajustes. La zona sale de una lista; que exista lo comprueba
 * el servidor. */
export const profileInput = z.object({
  name: accountName,
  handle: accountHandle,
  timezone: z.string().min(1),
});
export type ProfileInput = z.output<typeof profileInput>;

/** Cambiar la contraseña con la sesión abierta. */
export const changePasswordInput = newPasswordInput.extend({ current: z.string().min(1) });
export type ChangePasswordInput = z.output<typeof changePasswordInput>;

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

/** Página de una invitación: `/invitacion/<uuid en minúsculas>`. */
const INVITATION_PATH =
  /^\/invitacion\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Adónde vuelve quien se registró desde una invitación tras confirmar el email (FLUJO §1): solo la
 * página de una invitación, exacta. Cualquier otra cosa (otra ruta, otro host, `//`, mayúsculas,
 * consulta o fragmento) es `null`, y el destino lo decide el inicio.
 */
export function invitationReturnPath(value: unknown): string | null {
  return typeof value === "string" && INVITATION_PATH.test(value) ? value : null;
}
