"use client";

// `/ajustes/cuenta` (FLUJO §1): nombre, handle y zona horaria; cambiar la contraseña; y las sesiones
// abiertas, con «Cerrar las demás sesiones». Los cambios van por Better Auth, como el alta.
import { zodResolver } from "@hookform/resolvers/zod";
import type { AccountSettings, OpenSession } from "@foco/core";
import {
  type ChangePasswordInput,
  changePasswordInput,
  type ProfileInput,
  profileInput,
} from "@foco/core/account-forms";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { FormMessage } from "../account/account-shell";
import { askSignIn } from "../account/ask-sign-in";
import { authPost, type AuthResult } from "../account/auth-api";
import { passwordProblemOf, usePasswordMessage } from "../account/password-problem";
import { useHandleAvailability } from "../account/use-handle-availability";
import { useHydrated } from "../account/use-hydrated";
import { enqueueActivation } from "../api/activation-queue";
import { useTRPC } from "../api/trpc";
import { useReconnect } from "../realtime/realtime-provider";
import { Button } from "../ui/button";
import { TextField } from "../ui/text-field";
import { deviceOf } from "./device";
import { keepEdits } from "./keep-edits";

export function AccountSettingsView({
  account,
  timeZones,
  workspaceId,
}: {
  account: AccountSettings;
  timeZones: readonly string[];
  /** El workspace de la página, si tiene: una sesión nueva empieza sin activo. */
  workspaceId: string | null;
}) {
  return (
    <div className="flex max-w-2xl flex-col gap-10">
      <Profile account={account} timeZones={timeZones} />
      <Password email={account.email} workspaceId={workspaceId} />
      <Sessions sessions={account.sessions} timeZone={account.timeZone} />
    </div>
  );
}

/** Lo que no es de un campo concreto. Con la sesión cerrada, además, se ofrece volver a entrar. */
type Failure = "tooMany" | "failed";
function failureOf(result: AuthResult): Failure {
  if (result.status === 401) askSignIn();
  return result.status === 429 ? "tooMany" : "failed";
}

const PROFILE_ERRORS: Record<string, keyof ProfileInput> = {
  HANDLE_TAKEN: "handle",
  INVALID_HANDLE: "handle",
  INVALID_NAME: "name",
  INVALID_TIMEZONE: "timezone",
};

function Profile({
  account,
  timeZones,
}: {
  account: AccountSettings;
  timeZones: readonly string[];
}) {
  const t = useTranslations("ownAccount");
  const tf = useTranslations("account.fields");
  const te = useTranslations("account.errors");
  const router = useRouter();
  const hydrated = useHydrated();
  const [outcome, setOutcome] = useState<"saved" | Failure | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    getValues,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(profileInput),
    mode: "onTouched",
    defaultValues: { name: account.name, handle: account.handle, timezone: account.timeZone },
  });
  const handle = watch("handle");
  // El suyo no está libre, pero tampoco lo tiene otra persona.
  const availability = useHandleAvailability(handle === account.handle ? "" : handle);

  async function onSubmit(values: ProfileInput) {
    setOutcome(null);
    const sent = getValues();
    const result = await authPost("/update-user", values);
    if (result.status === 200) {
      const { kept, edited } = keepEdits(values, sent, getValues());
      reset(kept);
      setOutcome(edited ? null : "saved");
      router.refresh();
      return;
    }
    const field = result.code === null ? undefined : PROFILE_ERRORS[result.code];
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
    setOutcome(failureOf(result));
  }

  const taken = errors.handle ? errors.handle.message === "taken" : availability === "taken";
  return (
    <section aria-labelledby="cuenta-datos" className="flex flex-col gap-4">
      <h2 id="cuenta-datos" className="text-xl font-semibold">
        {t("profile")}
      </h2>
      <form
        method="post"
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
      >
        <TextField
          id="cuenta-nombre"
          label={tf("name")}
          autoComplete="name"
          error={
            errors.name
              ? tf(errors.name.message === "invisible" ? "nameInvisible" : "nameInvalid")
              : undefined
          }
          {...register("name")}
        />
        <TextField
          id="cuenta-handle"
          label={tf("handle")}
          hint={tf("handleHint")}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={taken ? tf("handleTaken") : errors.handle ? tf("handleInvalid") : undefined}
          status={
            availability === "checking"
              ? { tone: "neutral", text: tf("handleChecking") }
              : availability === "available"
                ? { tone: "success", text: tf("handleAvailable") }
                : undefined
          }
          {...register("handle", { setValueAs: (value: string) => value.trim().toLowerCase() })}
        />
        <TextField
          id="cuenta-email"
          type="email"
          label={tf("email")}
          hint={t("emailHint")}
          autoComplete="email"
          readOnly
          value={account.email}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor="cuenta-zona" className="text-sm font-semibold">
            {t("timeZone")}
          </label>
          <select
            id="cuenta-zona"
            aria-describedby={
              errors.timezone ? "cuenta-zona-ayuda cuenta-zona-error" : "cuenta-zona-ayuda"
            }
            aria-invalid={errors.timezone ? true : undefined}
            className="border-input bg-card min-h-12 w-full max-w-sm rounded-control border px-3"
            data-user-content
            {...register("timezone")}
            // Hasta que el formulario se registra, la elegida es esta y no la primera de la lista.
            defaultValue={account.timeZone}
            disabled={!hydrated}
          >
            {timeZones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replaceAll("_", " ")}
              </option>
            ))}
          </select>
          <p id="cuenta-zona-ayuda" className="text-muted-foreground text-sm">
            {t("timeZoneHint")}
          </p>
          <p id="cuenta-zona-error" aria-live="polite" className="text-destructive-text text-sm">
            {errors.timezone ? t("timeZoneInvalid") : null}
          </p>
        </div>
        {outcome === "tooMany" || outcome === "failed" ? (
          <FormMessage kind="error">{te(outcome)}</FormMessage>
        ) : null}
        <Button type="submit" className="self-start" disabled={isSubmitting || !hydrated}>
          {t(isSubmitting ? "saving" : "save")}
        </Button>
        {outcome === "saved" ? <FormMessage kind="info">{t("saved")}</FormMessage> : null}
      </form>
    </section>
  );
}

function Password({ email, workspaceId }: { email: string; workspaceId: string | null }) {
  const t = useTranslations("ownAccount");
  const tf = useTranslations("account.fields");
  const te = useTranslations("account.errors");
  const passwordMessage = usePasswordMessage();
  const router = useRouter();
  const hydrated = useHydrated();
  const reconnect = useReconnect();
  const { mutateAsync: setActive } = useMutation(useTRPC().session.setActive.mutationOptions());
  const [outcome, setOutcome] = useState<"changed" | "none" | Failure | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(changePasswordInput),
    mode: "onSubmit",
    defaultValues: { current: "", password: "" },
  });

  async function onSubmit(values: ChangePasswordInput) {
    setOutcome(null);
    const result = await authPost("/change-password", {
      currentPassword: values.current,
      newPassword: values.password,
      revokeOtherSessions: true,
    });
    if (result.status === 200) {
      reset();
      setOutcome("changed");
      // Quien la cambia sigue dentro con una sesión nueva, que nace sin workspace activo.
      if (workspaceId !== null) {
        await enqueueActivation({ workspaceId, send: () => setActive({ workspaceId }) });
      }
      reconnect();
      router.refresh();
      return;
    }
    const problem = passwordProblemOf(result.code);
    if (result.status === 400 && result.code === "INVALID_PASSWORD") {
      setError("current", { type: "server", message: "wrong" }, { shouldFocus: true });
    } else if (result.status === 400 && problem !== null) {
      setError("password", { type: "server", message: problem }, { shouldFocus: true });
    } else if (result.code === "CREDENTIAL_ACCOUNT_NOT_FOUND") setOutcome("none");
    else setOutcome(failureOf(result));
  }

  return (
    <section aria-labelledby="cuenta-contrasena" className="flex flex-col gap-4">
      <h2 id="cuenta-contrasena" className="text-xl font-semibold">
        {t("password")}
      </h2>
      <p className="text-muted-foreground">{t("passwordNote")}</p>
      <form
        method="post"
        noValidate
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
      >
        {/* Para que el gestor de contraseñas sepa de qué cuenta es la nueva. */}
        <input type="text" autoComplete="username" value={email} readOnly hidden />
        <TextField
          id="cuenta-actual"
          type="password"
          label={t("currentPassword")}
          autoComplete="current-password"
          error={
            errors.current
              ? t(errors.current.message === "wrong" ? "currentWrong" : "currentRequired")
              : undefined
          }
          {...register("current")}
        />
        <TextField
          id="cuenta-nueva"
          type="password"
          label={t("newPassword")}
          hint={tf("passwordHint")}
          autoComplete="new-password"
          error={errors.password ? passwordMessage(errors.password.message) : undefined}
          {...register("password")}
        />
        {outcome === "tooMany" || outcome === "failed" ? (
          <FormMessage kind="error">{te(outcome)}</FormMessage>
        ) : null}
        {outcome === "none" ? (
          <FormMessage kind="error">
            {t("noPassword")}{" "}
            <Link href="/recuperar" className="underline">
              {t("askLink")}
            </Link>
          </FormMessage>
        ) : null}
        <Button type="submit" className="self-start" disabled={isSubmitting || !hydrated}>
          {t(isSubmitting ? "changing" : "change")}
        </Button>
        {outcome === "changed" ? <FormMessage kind="info">{t("changed")}</FormMessage> : null}
      </form>
    </section>
  );
}

function Sessions({ sessions, timeZone }: { sessions: readonly OpenSession[]; timeZone: string }) {
  const t = useTranslations("ownAccount");
  const te = useTranslations("account.errors");
  const router = useRouter();
  const hydrated = useHydrated();
  const title = useRef<HTMLHeadingElement>(null);
  const [state, setState] = useState<"idle" | "closing" | "closed" | Failure>("idle");
  const others = sessions.length > 1;
  // El botón se va con las sesiones que cierra: el foco pasa al título de la lista.
  useEffect(() => {
    if (state === "closed" && !others) title.current?.focus();
  }, [state, others]);

  async function closeOthers() {
    if (state === "closing") return;
    setState("closing");
    const result = await authPost("/revoke-other-sessions", {});
    if (result.status !== 200) {
      setState(failureOf(result));
      return;
    }
    setState("closed");
    router.refresh();
  }

  return (
    <section aria-labelledby="cuenta-sesiones" className="flex flex-col gap-4">
      <h2
        id="cuenta-sesiones"
        ref={title}
        tabIndex={-1}
        className="text-xl font-semibold focus:outline-none"
      >
        {t("sessions")}
      </h2>
      <ul className="flex flex-col gap-3">
        {sessions.map((one) => (
          <SessionRow key={one.sessionId} session={one} timeZone={timeZone} />
        ))}
      </ul>
      <div aria-live="polite">
        {state === "closed" ? <FormMessage kind="info">{t("closedOthers")}</FormMessage> : null}
      </div>
      {state === "tooMany" || state === "failed" ? (
        <FormMessage kind="error">{te(state)}</FormMessage>
      ) : null}
      {others ? (
        <Button
          variant="secondary"
          className="self-start"
          disabled={!hydrated}
          aria-disabled={state === "closing"}
          onClick={() => void closeOthers()}
        >
          {t(state === "closing" ? "closing" : "closeOthers")}
        </Button>
      ) : null}
    </section>
  );
}

function SessionRow({ session, timeZone }: { session: OpenSession; timeZone: string }) {
  const t = useTranslations("ownAccount");
  const format = useFormatter();
  const device = deviceOf(session.userAgent);
  return (
    <li className="border-border flex flex-col gap-1 border-b pb-3">
      <span className="flex flex-wrap items-center gap-2 font-semibold">
        {device === null
          ? t("unknownDevice")
          : t("device", {
              browser: t(`browsers.${device.browser}`),
              system: t(`systems.${device.system}`),
            })}
        {session.current ? (
          <span className="bg-brand-soft text-on-brand-soft rounded-control px-2 text-sm">
            {t("current")}
          </span>
        ) : null}
      </span>
      <span className="text-muted-foreground text-sm">
        {t("opened", {
          date: format.dateTime(new Date(session.openedAt), {
            dateStyle: "long",
            timeStyle: "short",
            timeZone,
          }),
        })}
      </span>
    </li>
  );
}
