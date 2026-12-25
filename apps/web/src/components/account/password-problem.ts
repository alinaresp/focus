"use client";

// Por qué no vale una contraseña nueva, dicho igual al registrarse, al restablecerla y al cambiarla.
import type { PasswordProblem } from "@foco/core/account-forms";
import { useTranslations } from "next-intl";

const PROBLEMS = {
  too_short: "passwordTooShort",
  too_long: "passwordTooLong",
  too_common: "passwordTooCommon",
  contains_identity: "passwordContainsIdentity",
} as const satisfies Record<PasswordProblem, string>;

/** El motivo que trae el código de error del servidor (`PASSWORD_TOO_COMMON`), si es uno. */
export function passwordProblemOf(code: string | null): PasswordProblem | null {
  const problem = code?.startsWith("PASSWORD_") ? code.slice("PASSWORD_".length).toLowerCase() : "";
  return Object.hasOwn(PROBLEMS, problem) ? (problem as PasswordProblem) : null;
}

export function usePasswordMessage(): (problem: string | undefined) => string {
  const t = useTranslations("account.fields");
  return (problem) => t(PROBLEMS[problem as PasswordProblem] ?? PROBLEMS.too_short);
}
