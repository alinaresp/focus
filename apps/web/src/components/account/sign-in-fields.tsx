"use client";

// Formulario de entrar, para su página y para la hoja «Vuelve a entrar». Sin verificar no hay sesión:
// Better Auth responde 403 y reenvía el enlace (como mucho uno por minuto).
import { signInInput, type SignInInput } from "@foco/core/account-forms";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "../ui/button";
import { TextField } from "../ui/text-field";
import { FormMessage } from "./account-shell";
import { authPost } from "./auth-api";
import { ResendVerification } from "./resend-verification";
import { useHydrated } from "./use-hydrated";

type Outcome = "wrong" | "unverified" | "tooMany" | "failed";

function outcomeOf(status: number): Outcome {
  if (status === 401) return "wrong";
  if (status === 403) return "unverified";
  return status === 429 ? "tooMany" : "failed";
}

/** La cuenta que acaba de entrar, según la respuesta de Better Auth. */
function userIdOf(data: unknown): string | null {
  const id = (data as { user?: { id?: unknown } } | null)?.user?.id;
  return typeof id === "string" ? id : null;
}

export function SignInFields({
  callbackURL,
  onSignedIn,
  onBusy,
  secondary,
}: {
  /** Desde una invitación, el enlace de verificación que reenvíe entrar sin verificar vuelve a ella. */
  callbackURL?: string;
  onSignedIn: (userId: string | null) => void | Promise<void>;
  /** Al empezar a entrar y al terminar. */
  onBusy?: (busy: boolean) => void;
  /** Junto al botón de entrar. */
  secondary?: ReactNode;
}) {
  const t = useTranslations("signIn");
  const tf = useTranslations("account.fields");
  const te = useTranslations("account.errors");
  const id = useId();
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
  const callback = callbackURL === undefined ? {} : { callbackURL };

  async function onSubmit(values: SignInInput) {
    setOutcome(null);
    onBusy?.(true);
    const result = await authPost("/sign-in/email", { ...values, ...callback });
    if (result.status === 200) await onSignedIn(userIdOf(result.data));
    else setOutcome({ kind: outcomeOf(result.status), email: values.email });
    onBusy?.(false);
  }

  return (
    <>
      {/* POST y sin enviar hasta hidratar: las credenciales nunca acaban en una URL. */}
      <form
        method="post"
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
      >
        <TextField
          id={`${id}-email`}
          type="email"
          label={tf("email")}
          // El email es el identificador con el que se entra: el gestor de contraseñas lo guarda.
          autoComplete="username"
          error={errors.email ? tf("emailInvalid") : undefined}
          {...register("email")}
        />
        <TextField
          id={`${id}-contrasena`}
          type="password"
          label={tf("password")}
          autoComplete="current-password"
          error={errors.password ? tf("passwordRequired") : undefined}
          {...register("password")}
        />
        {outcome === null ? null : (
          <FormMessage kind={outcome.kind === "unverified" ? "info" : "error"}>
            {outcome.kind === "failed" ? te("failed") : t(outcome.kind)}
          </FormMessage>
        )}
        <div className="flex flex-col gap-2">
          <Button type="submit" disabled={isSubmitting || !hydrated}>
            {isSubmitting ? t("submitting") : t("submit")}
          </Button>
          {secondary}
        </div>
      </form>
      {outcome?.kind === "unverified" ? (
        <ResendVerification email={outcome.email} {...callback} />
      ) : null}
    </>
  );
}
