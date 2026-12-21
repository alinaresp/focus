"use client";

// Entrar (FLUJO §1): email y contraseña. Sin verificar no hay sesión: Better Auth responde 403 y
// reenvía el enlace (como mucho uno por minuto). Tras entrar se vuelve a `volver`, ya validada.
import { invitationReturnPath } from "@foco/core/account-forms";
import { zodResolver } from "@hookform/resolvers/zod";
import { signInInput, type SignInInput } from "@foco/core/account-forms";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { AccountShell, FormMessage } from "../../components/account/account-shell";
import { authPost } from "../../components/account/auth-api";
import { ResendVerification } from "../../components/account/resend-verification";
import { useHydrated } from "../../components/account/use-hydrated";
import { Button, buttonClass } from "../../components/ui/button";
import { TextField } from "../../components/ui/text-field";

type Outcome = "wrong" | "unverified" | "tooMany" | "failed";

export function SignInForm({ returnPath }: { returnPath: string }) {
  const invitation = invitationReturnPath(returnPath);
  const t = useTranslations("signIn");
  const tf = useTranslations("account.fields");
  const te = useTranslations("account.errors");
  const [outcome, setOutcome] = useState<{ kind: Outcome; email: string } | null>(null);
  const hydrated = useHydrated();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(signInInput),
    mode: "onTouched",
    defaultValues: { email: "", password: "" },
  });

  async function onSubmit(values: SignInInput) {
    setOutcome(null);
    // Desde una invitación, el enlace de verificación que reenvíe entrar sin verificar vuelve a ella.
    const result = await authPost("/sign-in/email", {
      ...values,
      ...(invitation === null ? {} : { callbackURL: invitation }),
    });
    if (result.status === 200) {
      window.location.assign(returnPath);
      return;
    }
    const kind: Outcome =
      result.status === 401
        ? "wrong"
        : result.status === 403
          ? "unverified"
          : result.status === 429
            ? "tooMany"
            : "failed";
    setOutcome({ kind, email: values.email });
  }

  const message =
    outcome === null
      ? null
      : outcome.kind === "wrong"
        ? t("wrong")
        : outcome.kind === "unverified"
          ? t("unverified")
          : outcome.kind === "tooMany"
            ? t("tooMany")
            : te("failed");

  return (
    <AccountShell title={t("title")}>
      {/* POST y sin enviar hasta hidratar: las credenciales nunca acaban en una URL. */}
      <form
        method="post"
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
      >
        <TextField
          id="email"
          type="email"
          label={tf("email")}
          // El email es el identificador con el que se entra: el gestor de contraseñas lo guarda.
          autoComplete="username"
          error={errors.email ? tf("emailInvalid") : undefined}
          {...register("email")}
        />
        <TextField
          id="contrasena"
          type="password"
          label={tf("password")}
          autoComplete="current-password"
          error={errors.password ? tf("passwordRequired") : undefined}
          {...register("password")}
        />
        {message === null ? null : (
          <FormMessage kind={outcome?.kind === "unverified" ? "info" : "error"}>
            {message}
          </FormMessage>
        )}
        <Button type="submit" disabled={isSubmitting || !hydrated}>
          {isSubmitting ? t("submitting") : t("submit")}
        </Button>
      </form>
      {outcome?.kind === "unverified" ? (
        <ResendVerification
          email={outcome.email}
          {...(invitation === null ? {} : { callbackURL: invitation })}
        />
      ) : null}
      <Link href="/recuperar" className={buttonClass("ghost", "self-start px-0")}>
        {t("forgot")}
      </Link>
      <p>
        {t("noAccount")}{" "}
        <Link href="/registro" className="text-link underline">
          {t("signUp")}
        </Link>
      </p>
    </AccountShell>
  );
}
