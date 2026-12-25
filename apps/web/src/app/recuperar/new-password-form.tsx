"use client";

// Contraseña nueva desde el enlace del email (FLUJO §1). Al guardarla, Better Auth cierra las
// demás sesiones y, si el email está verificado, core abre una nueva: se entra. Sin verificar, la
// contraseña cambia pero hay que entrar (y verificar) después.
import { zodResolver } from "@hookform/resolvers/zod";
import { newPasswordInput, type NewPasswordInput } from "@foco/core/account-forms";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { FormMessage } from "../../components/account/account-shell";
import { authPost } from "../../components/account/auth-api";
import { passwordProblemOf, usePasswordMessage } from "../../components/account/password-problem";
import { useHydrated } from "../../components/account/use-hydrated";
import { Button, buttonClass } from "../../components/ui/button";
import { TextField } from "../../components/ui/text-field";

export function NewPasswordForm({ token }: { token: string }) {
  const t = useTranslations("recover");
  const tf = useTranslations("account.fields");
  const te = useTranslations("account.errors");
  const passwordMessage = usePasswordMessage();
  const hydrated = useHydrated();
  const [outcome, setOutcome] = useState<
    "invalid" | "done" | "superseded" | "tooMany" | "failed" | null
  >(null);
  // Cuando el formulario se sustituye por la confirmación, el foco pasa a su enlace, que lleva el
  // mensaje como descripción: el lector de pantalla lee los dos.
  const next = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (outcome === "done" || outcome === "superseded") next.current?.focus();
  }, [outcome]);
  const {
    register,
    handleSubmit,
    setError,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(newPasswordInput),
    mode: "onTouched",
    defaultValues: { password: "" },
  });

  async function onSubmit(values: NewPasswordInput) {
    setOutcome(null);
    const result = await authPost("/reset-password", { token, newPassword: values.password });
    if (result.status === 200) {
      // La respuesta dice si este restablecimiento abrió sesión (no basta otra ya abierta).
      const data = (typeof result.data === "object" && result.data !== null ? result.data : {}) as {
        signedIn?: unknown;
        superseded?: unknown;
      };
      if (data.signedIn === true) {
        window.location.assign("/");
        return;
      }
      setOutcome(data.superseded === true ? "superseded" : "done");
      return;
    }
    const problem = passwordProblemOf(result.code);
    if (result.status === 400 && problem !== null) {
      // Si la contraseña cambió mientras se enviaba, el error era de la anterior.
      if (getValues("password") !== values.password) return;
      setError("password", { type: "server", message: problem }, { shouldFocus: true });
      return;
    }
    setOutcome(
      result.status === 429
        ? "tooMany"
        : result.status >= 400 && result.status < 500
          ? "invalid"
          : "failed",
    );
  }

  if (outcome === "done") {
    return (
      <>
        <FormMessage kind="info" id="recuperar-resultado">
          {t("done")}
        </FormMessage>
        <Link
          ref={next}
          href="/entrar"
          aria-describedby="recuperar-resultado"
          className={buttonClass("primary", "self-stretch")}
        >
          {t("signIn")}
        </Link>
      </>
    );
  }
  if (outcome === "superseded") {
    return (
      <>
        <FormMessage kind="error" id="recuperar-resultado">
          {t("superseded")}
        </FormMessage>
        <Link
          ref={next}
          href="/recuperar"
          aria-describedby="recuperar-resultado"
          className={buttonClass("primary", "self-stretch")}
        >
          {t("requestAgain")}
        </Link>
      </>
    );
  }

  return (
    <>
      <p className="text-muted-foreground">{t("newIntro")}</p>
      <form
        method="post"
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
      >
        <TextField
          id="contrasena"
          type="password"
          label={t("newPassword")}
          hint={tf("passwordHint")}
          autoComplete="new-password"
          error={errors.password ? passwordMessage(errors.password.message) : undefined}
          {...register("password")}
        />
        <Button type="submit" disabled={isSubmitting || !hydrated}>
          {isSubmitting ? t("saving") : t("save")}
        </Button>
      </form>
      <div aria-live="polite">
        {outcome === "invalid" ? <FormMessage kind="error">{t("invalid")}</FormMessage> : null}
        {outcome === "tooMany" ? <FormMessage kind="error">{te("tooMany")}</FormMessage> : null}
        {outcome === "failed" ? <FormMessage kind="error">{te("failed")}</FormMessage> : null}
      </div>
      {outcome === "invalid" ? (
        <Link href="/recuperar" className={buttonClass("secondary")}>
          {t("requestAgain")}
        </Link>
      ) : null}
    </>
  );
}
