"use client";

// Ajustes › General: renombrar (owner y admin), ver la clave y la dirección, y borrar el workspace
// escribiendo su clave (solo el owner). Lo que se muestra lo decide `allowed`, que viene de `core`.
import type { WorkspaceSettings } from "@foco/core";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormMessage } from "../../../../../components/account/account-shell";
import { useHydrated } from "../../../../../components/account/use-hydrated";
import { apiError } from "../../../../../components/api/errors";
import { useTRPC } from "../../../../../components/api/trpc";
import { Button } from "../../../../../components/ui/button";
import { TextField } from "../../../../../components/ui/text-field";

export function GeneralSettings({ settings, host }: { settings: WorkspaceSettings; host: string }) {
  const t = useTranslations("settings.general");
  const ts = useTranslations("settings");
  const trpc = useTRPC();
  const router = useRouter();
  const hydrated = useHydrated();

  const [name, setName] = useState(settings.name);
  const [renameOutcome, setRenameOutcome] = useState<"saved" | "invalid" | "failed" | null>(null);
  const rename = useMutation(trpc.workspaces.rename.mutationOptions());

  const [confirmKey, setConfirmKey] = useState("");
  const [deleteOutcome, setDeleteOutcome] = useState<"mismatch" | "failed" | null>(null);
  const [leaving, setLeaving] = useState(false);
  const remove = useMutation(trpc.workspaces.delete.mutationOptions());

  async function onRename(event: React.FormEvent) {
    event.preventDefault();
    setRenameOutcome(null);
    try {
      await rename.mutateAsync({ workspaceId: settings.workspaceId, name });
      setRenameOutcome("saved");
      router.refresh();
    } catch (error) {
      setRenameOutcome(apiError(error).reason === "name_invalid" ? "invalid" : "failed");
    }
  }

  async function onDelete(event: React.FormEvent) {
    event.preventDefault();
    setDeleteOutcome(null);
    try {
      await remove.mutateAsync({ workspaceId: settings.workspaceId, confirmKey });
      setLeaving(true);
      // El inicio decide adónde ir sin este workspace.
      window.location.assign("/");
    } catch (error) {
      setDeleteOutcome(apiError(error).reason === "key_mismatch" ? "mismatch" : "failed");
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4">
        {settings.allowed.rename ? (
          <form method="post" noValidate onSubmit={onRename} className="flex flex-col gap-4">
            <TextField
              id="nombre"
              label={t("name")}
              autoComplete="organization"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setRenameOutcome(null);
              }}
              error={renameOutcome === "invalid" ? t("nameInvalid") : undefined}
            />
            <Button type="submit" className="self-start" disabled={rename.isPending || !hydrated}>
              {rename.isPending ? t("saving") : t("save")}
            </Button>
          </form>
        ) : null}
        <div aria-live="polite">
          {renameOutcome === "saved" ? <FormMessage kind="info">{t("saved")}</FormMessage> : null}
          {renameOutcome === "failed" ? (
            <FormMessage kind="error">{ts("failed")}</FormMessage>
          ) : null}
        </div>
        <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[auto_1fr]">
          {settings.allowed.rename ? null : (
            <>
              <dt className="font-semibold">{t("name")}</dt>
              <dd className="wrap-anywhere" data-user-content>
                {settings.name}
              </dd>
            </>
          )}
          <dt className="font-semibold">{t("key")}</dt>
          <dd>
            <span className="font-mono" data-user-content>
              {settings.key}
            </span>{" "}
            <span className="text-muted-foreground text-sm">{t("keyFixed")}</span>
          </dd>
          <dt className="font-semibold">{t("address")}</dt>
          <dd className="font-mono text-sm break-all" data-user-content>
            {`${host}/w/${settings.slug}`}
          </dd>
        </dl>
      </section>

      {settings.allowed.delete ? (
        <section className="flex flex-col gap-4" aria-labelledby="general-borrar">
          <h2 id="general-borrar" className="text-xl font-semibold">
            {t("deleteTitle")}
          </h2>
          <p className="text-muted-foreground">{t("deleteIntro")}</p>
          <form method="post" noValidate onSubmit={onDelete} className="flex flex-col gap-4">
            <TextField
              id="borrar-clave"
              label={t("confirmKey")}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="max-w-60"
              value={confirmKey}
              onChange={(event) => {
                setConfirmKey(event.target.value);
                setDeleteOutcome(null);
              }}
              error={deleteOutcome === "mismatch" ? t("keyMismatch") : undefined}
            />
            {deleteOutcome === "failed" ? (
              <FormMessage kind="error">{ts("failed")}</FormMessage>
            ) : null}
            <Button
              type="submit"
              variant="destructive"
              className="self-start"
              disabled={remove.isPending || leaving || !hydrated}
            >
              {remove.isPending || leaving ? t("deleting") : t("delete")}
            </Button>
          </form>
        </section>
      ) : null}
    </div>
  );
}
