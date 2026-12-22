"use client";

// Alta (FLUJO §1): nombre, handle (sugerido desde el nombre y validado en vivo), email y
// contraseña; la zona horaria sale del navegador. La respuesta correcta es siempre la misma, exista
// o no el email: la pantalla tampoco lo distingue. Desde una invitación (FLUJO §4), con el email
// fijado y el texto de la invitación.
import { zodResolver } from "@hookform/resolvers/zod";
import {
  newSignupProof,
  SIGNUP_PROOF_HEADER,
  SIGNUP_PROOF_PATTERN,
  signUpInput,
  suggestHandle,
  type SignUpInput,
} from "@foco/core/account-forms";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { AccountShell, FormMessage } from "../../components/account/account-shell";
import { authPost } from "../../components/account/auth-api";
import { ResendVerification } from "../../components/account/resend-verification";
import { useHydrated } from "../../components/account/use-hydrated";
import { useHandleAvailability } from "../../components/account/use-handle-availability";
import { Button, buttonClass } from "../../components/ui/button";
import { TextField } from "../../components/ui/text-field";

const PASSWORD_PROBLEMS = ["too_short", "too_long", "too_common", "contains_identity"] as const;
type PasswordProblem = (typeof PASSWORD_PROBLEMS)[number];
const SERVER_FIELD_ERRORS: Record<string, keyof SignUpInput> = {
  HANDLE_TAKEN: "handle",
  INVALID_HANDLE: "handle",
  INVALID_NAME: "name",
  INVALID_EMAIL: "email",
};

function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/** Alta desde una invitación: el email invitado, fijo; título, entrada y botón propios. */
export interface InvitedSignUp {
  email: string;
  title: ReactNode;
  intro: ReactNode;
  submit: string;
  haveAccount: string;
  signIn: string;
  signInHref: string;
  /** La página de la invitación: el enlace de verificación devuelve ahí (FLUJO §1). */
  returnPath: string;
}

const SIGNUP_PROOF_KEY = "foco.signupProof";

/** La prueba del alta que propone este navegador (D31): la misma en todas sus pestañas, para que
 * dos altas solapadas del mismo email no dejen cookies distintas. La primera escritura va bajo un
 * Web Lock, así que dos pestañas que la piden a la vez reciben la misma. Sin almacenamiento, una
 * nueva. */
async function browserSignupProof(): Promise<string> {
  const readOrCreate = () => {
    const stored = window.localStorage.getItem(SIGNUP_PROOF_KEY);
    if (stored !== null && SIGNUP_PROOF_PATTERN.test(stored)) return stored;
    const fresh = newSignupProof();
    window.localStorage.setItem(SIGNUP_PROOF_KEY, fresh);
    return fresh;
  };
  try {
    if (typeof navigator.locks === "undefined") return readOrCreate();
    return await navigator.locks.request(SIGNUP_PROOF_KEY, readOrCreate);
  } catch {
    return newSignupProof();
  }
}

export function SignUpForm({ invited }: { invited?: InvitedSignUp } = {}) {
  const t = useTranslations("signUp");
  const tf = useTranslations("account.fields");
  const te = useTranslations("account.errors");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const hydrated = useHydrated();
  const sentTitle = useRef<HTMLHeadingElement>(null);
  // La de este navegador, fijada al primer envío: la misma aunque el almacenamiento falle.
  const signupProof = useRef<string | null>(null);
  // El formulario desaparece con el botón que tenía el foco: pasa al título de la confirmación.
  useEffect(() => {
    if (sentTo !== null) sentTitle.current?.focus();
  }, [sentTo]);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getFieldState,
    getValues,
    watch,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(signUpInput),
    mode: "onTouched",
    defaultValues: { name: "", handle: "", email: invited?.email ?? "", password: "" },
  });
  const handle = watch("handle");
  const availability = useHandleAvailability(handle);

  async function onSubmit(values: SignUpInput) {
    const timezone = browserTimeZone();
    signupProof.current ??= await browserSignupProof();
    const result = await authPost(
      "/sign-up/email",
      {
        ...values,
        ...(timezone === undefined ? {} : { timezone }),
        ...(invited === undefined ? {} : { callbackURL: invited.returnPath }),
      },
      { headers: { [SIGNUP_PROOF_HEADER]: signupProof.current } },
    );
    if (result.status === 200) {
      setSentTo(values.email);
      return;
    }
    const field = result.code === null ? undefined : SERVER_FIELD_ERRORS[result.code];
    if (result.status === 400 && field !== undefined) {
      // Si el campo cambió mientras se enviaba, el error es del valor anterior: no se aplica.
      if (getValues(field) !== values[field]) return;
      setError(
        field,
        { type: "server", message: result.code === "HANDLE_TAKEN" ? "taken" : "" },
        { shouldFocus: true },
      );
      return;
    }
    const problem = result.code?.startsWith("PASSWORD_")
      ? result.code.slice("PASSWORD_".length).toLowerCase()
      : null;
    if (
      result.status === 400 &&
      problem !== null &&
      PASSWORD_PROBLEMS.includes(problem as PasswordProblem)
    ) {
      setError("password", { type: "server", message: problem }, { shouldFocus: true });
      return;
    }
    setError("root.server", { type: result.status === 429 ? "tooMany" : "failed" });
  }

  function passwordMessage(problem: string | undefined) {
    switch (problem) {
      case "too_long":
        return tf("passwordTooLong");
      case "too_common":
        return tf("passwordTooCommon");
      case "contains_identity":
        return tf("passwordContainsIdentity");
      default:
        return tf("passwordTooShort");
    }
  }

  if (sentTo !== null) {
    return (
      <AccountShell title={t("sentTitle")} titleRef={sentTitle}>
        <FormMessage kind="info">{t("sent")}</FormMessage>
        <ResendVerification
          email={sentTo}
          {...(invited === undefined ? {} : { callbackURL: invited.returnPath })}
        />
        <Link href={invited?.signInHref ?? "/entrar"} className={buttonClass("secondary")}>
          {invited?.signIn ?? t("signIn")}
        </Link>
      </AccountShell>
    );
  }

  const nameField = register("name", {
    onChange: (event: { target: { value: string } }) => {
      // Mientras no se toque el handle, se sugiere desde el nombre.
      const state = getFieldState("handle");
      if (!state.isDirty) {
        // Con un error a la vista (tras enviar vacío), la sugerencia nueva se vuelve a validar.
        setValue("handle", suggestHandle(event.target.value), { shouldValidate: state.invalid });
      }
    },
  });
  const handleError = errors.handle
    ? errors.handle.message === "taken"
      ? tf("handleTaken")
      : tf("handleInvalid")
    : availability === "taken"
      ? tf("handleTaken")
      : undefined;

  return (
    <AccountShell title={invited?.title ?? t("title")}>
      {invited?.intro}
      {/* POST y sin enviar hasta hidratar: las credenciales nunca acaban en una URL. */}
      <form
        method="post"
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
      >
        <TextField
          id="nombre"
          label={tf("name")}
          autoComplete="name"
          error={
            errors.name
              ? tf(errors.name.message === "invisible" ? "nameInvisible" : "nameInvalid")
              : undefined
          }
          {...nameField}
        />
        <TextField
          id="handle"
          label={tf("handle")}
          hint={tf("handleHint")}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={handleError}
          status={
            availability === "checking"
              ? { tone: "neutral", text: tf("handleChecking") }
              : availability === "available"
                ? { tone: "success", text: tf("handleAvailable") }
                : undefined
          }
          {...register("handle", {
            setValueAs: (value: string) => value.trim().toLowerCase(),
          })}
        />
        <TextField
          id="email"
          type="email"
          label={tf("email")}
          // El email es el identificador con el que se entra: el gestor de contraseñas lo guarda.
          autoComplete="username"
          readOnly={invited !== undefined}
          error={errors.email ? tf("emailInvalid") : undefined}
          {...register("email")}
        />
        <TextField
          id="contrasena"
          type="password"
          label={tf("password")}
          hint={tf("passwordHint")}
          autoComplete="new-password"
          error={errors.password ? passwordMessage(errors.password.message) : undefined}
          {...register("password")}
        />
        {errors.root?.["server"] ? (
          <FormMessage kind="error">
            {errors.root["server"].type === "tooMany" ? te("tooMany") : te("failed")}
          </FormMessage>
        ) : null}
        <Button type="submit" disabled={isSubmitting || !hydrated}>
          {isSubmitting ? t("submitting") : (invited?.submit ?? t("submit"))}
        </Button>
      </form>
      <p>
        {invited?.haveAccount ?? t("haveAccount")}{" "}
        <Link href={invited?.signInHref ?? "/entrar"} className="text-link underline">
          {invited?.signIn ?? t("signIn")}
        </Link>
      </p>
      <p className="text-muted-foreground text-sm">{t("verifyNotice")}</p>
    </AccountShell>
  );
}
