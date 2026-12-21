"use client";

// Pedir el enlace de recuperación (FLUJO §1): la misma respuesta exista o no la cuenta.
import { zodResolver } from "@hookform/resolvers/zod";
import {
  passwordResetRequestInput,
  type PasswordResetRequestInput,
} from "@foco/core/account-forms";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { FormMessage } from "../../components/account/account-shell";
import { authPost } from "../../components/account/auth-api";
import { useHydrated } from "../../components/account/use-hydrated";
import { Button } from "../../components/ui/button";
import { TextField } from "../../components/ui/text-field";

export function RequestResetForm() {
  const t = useTranslations("recover");
  const ta = useTranslations("account");
  const hydrated = useHydrated();
  const [outcome, setOutcome] = useState<"sent" | "wait" | "failed" | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(passwordResetRequestInput),
    mode: "onTouched",
    defaultValues: { email: "" },
  });

  async function onSubmit(values: PasswordResetRequestInput) {
    const result = await authPost("/request-password-reset", values);
    setOutcome(result.status === 200 ? "sent" : result.status === 429 ? "wait" : "failed");
  }

  return (
    <>
      <p className="text-muted-foreground">{t("intro")}</p>
      {/* POST y sin enviar hasta hidratar, como los demás formularios de cuenta. */}
      <form
        method="post"
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
      >
        <TextField
          id="email"
          type="email"
          label={ta("fields.email")}
          autoComplete="username"
          error={errors.email ? ta("fields.emailInvalid") : undefined}
          // Mientras se envía no se edita, y editarlo borra el resultado: así el aviso siempre es
          // del email que se ve.
          readOnly={isSubmitting}
          {...register("email", { onChange: () => setOutcome(null) })}
        />
        <Button type="submit" disabled={isSubmitting || !hydrated}>
          {isSubmitting ? t("submitting") : t("submit")}
        </Button>
      </form>
      <div aria-live="polite">
        {outcome === "sent" ? <FormMessage kind="info">{t("sent")}</FormMessage> : null}
        {outcome === "wait" ? <FormMessage kind="error">{ta("resend.wait")}</FormMessage> : null}
        {outcome === "failed" ? (
          <FormMessage kind="error">{ta("errors.failed")}</FormMessage>
        ) : null}
      </div>
    </>
  );
}
