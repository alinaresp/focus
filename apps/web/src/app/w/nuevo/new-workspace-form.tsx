"use client";

// Crear workspace (FLUJO §2): nombre, clave sugerida desde el nombre (editable hasta crear) y la
// dirección que tendrá. Al crear, el workspace pasa a ser el activo y se ofrece invitar personas
// (ahora o más tarde) antes de su inicio.
import { zodResolver } from "@hookform/resolvers/zod";
import { newWorkspaceInput, type NewWorkspaceInput } from "@foco/core/workspace-forms";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { FormMessage } from "../../../components/account/account-shell";
import { authPost } from "../../../components/account/auth-api";
import { useHydrated } from "../../../components/account/use-hydrated";
import { apiError } from "../../../components/api/errors";
import { useTRPC } from "../../../components/api/trpc";
import { Button } from "../../../components/ui/button";
import { TextField } from "../../../components/ui/text-field";
import { useDebounced } from "../../../components/use-debounced";

const KEY_PATTERN = /^[A-Z]{2,5}$/;
const DEBOUNCE_MS = 400;
/** Lo más largo que acepta la API al sugerir (`shortText`). */
const SUGGEST_MAX = 200;

export function NewWorkspaceForm({ host }: { host: string }) {
  const t = useTranslations("newWorkspace");
  const te = useTranslations("account.errors");
  const trpc = useTRPC();
  const hydrated = useHydrated();
  const [leaving, setLeaving] = useState(false);
  /** Workspace creado que no se pudo activar: se reintenta sin volver a crearlo. */
  const [unopened, setUnopened] = useState<{ workspaceId: string; slug: string } | null>(null);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getFieldState,
    getValues,
    watch,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm({
    resolver: zodResolver(newWorkspaceInput),
    mode: "onTouched",
    defaultValues: { name: "", key: "" },
  });
  const name = watch("name").replace(/\s+/g, " ").trim();
  const key = watch("key");
  const settledName = useDebounced(name, DEBOUNCE_MS);
  // Un nombre vacío o de más de 200 caracteres no se consulta: lo rechaza la validación.
  const suggestable = (value: string) => value !== "" && value.length <= SUGGEST_MAX;
  const suggestion = useQuery(
    trpc.workspaces.suggestKey.queryOptions(
      { name: settledName },
      { enabled: suggestable(settledName) },
    ),
  );
  const current = settledName === name ? suggestion.data : undefined;
  const suggestFailed = settledName === name && suggestion.isError;
  // Con la clave sugerida (sin tocar), no se envía hasta tener la del nombre actual: si no, se
  // guardaría la del nombre anterior, y la clave no se puede cambiar después.
  // Si la sugerencia falla, se escribe a mano (la clave se vacía, abajo).
  const suggesting =
    dirtyFields.key !== true &&
    suggestable(name) &&
    !suggestFailed &&
    (current === undefined || suggestion.isFetching);

  // Mientras no se toque la clave, se sugiere desde el nombre.
  // Sin candidata libre, la clave se vacía: nunca queda la del nombre anterior.
  useEffect(() => {
    if (suggestion.data === undefined) return;
    const state = getFieldState("key");
    if (!state.isDirty) {
      setValue("key", suggestion.data.key ?? "", { shouldValidate: state.invalid });
    }
  }, [suggestion.data, getFieldState, setValue]);
  useEffect(() => {
    if (!suggestFailed) return;
    if (!getFieldState("key").isDirty) setValue("key", "");
  }, [suggestFailed, getFieldState, setValue]);

  const create = useMutation(trpc.workspaces.create.mutationOptions());

  async function open(created: { workspaceId: string; slug: string }) {
    setLeaving(true);
    const result = await authPost("/organization/set-active", {
      organizationId: created.workspaceId,
    });
    if (result.status === 200) {
      window.location.assign(`/w/${encodeURIComponent(created.slug)}/ajustes/personas?nuevo=1`);
      return;
    }
    setLeaving(false);
    setUnopened(created);
  }

  async function onSubmit(values: NewWorkspaceInput) {
    if (suggesting) return;
    try {
      const created = await create.mutateAsync(values);
      await open(created);
    } catch (error) {
      const { code, reason } = apiError(error);
      // La sugerencia en caché pudo quedar ocupada: se vuelve a pedir (sin pisar una clave escrita).
      if (reason === "key_taken" || reason === "slug_taken") {
        void queryClient.invalidateQueries(trpc.workspaces.suggestKey.pathFilter());
      }
      if (reason === "key_taken" || reason === "key_invalid") {
        // Si la clave cambió mientras se enviaba, el error era de la anterior.
        if (getValues("key").trim().toUpperCase() !== values.key) return;
        setError(
          "key",
          { type: "server", message: reason === "key_taken" ? "taken" : "" },
          { shouldFocus: true },
        );
        return;
      }
      if (reason === "name_invalid") {
        setError("name", { type: "server" }, { shouldFocus: true });
        return;
      }
      setError("root.server", {
        type:
          reason === "slug_taken"
            ? "slugTaken"
            : code === "TOO_MANY_REQUESTS"
              ? "tooMany"
              : "failed",
      });
    }
  }

  const serverError = errors.root?.["server"]?.type;
  if (unopened !== null) {
    return (
      <div className="flex flex-col gap-4">
        <FormMessage kind="error">{t("openFailed")}</FormMessage>
        <Button type="button" disabled={leaving} onClick={() => void open(unopened)}>
          {t("open")}
        </Button>
      </div>
    );
  }
  return (
    <form
      method="post"
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      className="flex flex-col gap-4"
    >
      <TextField
        id="nombre"
        label={t("name")}
        autoComplete="organization"
        error={errors.name ? t("nameInvalid") : undefined}
        {...register("name")}
      />
      <TextField
        id="clave"
        label={t("key")}
        hint={KEY_PATTERN.test(key) ? `${t("keyHint")} ${t("keyPreview", { key })}` : t("keyHint")}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={5}
        className="max-w-40"
        error={
          errors.key
            ? errors.key.message === "taken"
              ? t("keyTaken")
              : t("keyInvalid")
            : undefined
        }
        {...register("key", { setValueAs: (value: string) => value.trim().toUpperCase() })}
      />
      <div className="flex flex-col gap-1">
        <span id="direccion" className="text-sm font-semibold">
          {t("address")}
        </span>
        <output aria-labelledby="direccion" className="font-mono text-sm break-all">
          {suggestFailed ? (
            <span className="text-muted-foreground font-sans">{t("suggestFailed")}</span>
          ) : current === undefined ? (
            <span className="text-muted-foreground font-sans">{t("addressPending")}</span>
          ) : (
            <span data-user-content>{`${host}/w/${current.slug}`}</span>
          )}
        </output>
      </div>
      {serverError === undefined ? null : (
        <FormMessage kind="error">
          {serverError === "slugTaken"
            ? t("slugTaken")
            : serverError === "tooMany"
              ? te("tooMany")
              : te("failed")}
        </FormMessage>
      )}
      <Button type="submit" disabled={isSubmitting || leaving || suggesting || !hydrated}>
        {isSubmitting || leaving ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
