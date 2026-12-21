"use client";

// Transferir la propiedad (FLUJO §5): se elige un admin y se confirma escribiendo la clave del
// workspace. El admin pasa a owner y quien transfiere, a admin; después ya no ve esta sección.
import type { WorkspaceSettings } from "@foco/core";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormMessage } from "../../../../../components/account/account-shell";
import { useHydrated } from "../../../../../components/account/use-hydrated";
import { apiError } from "../../../../../components/api/errors";
import { useTRPC } from "../../../../../components/api/trpc";
import { Button, buttonClass } from "../../../../../components/ui/button";
import { TextField } from "../../../../../components/ui/text-field";

interface Admin {
  userId: string;
  name: string;
  handle: string;
}

export function TransferForm({
  settings,
  admins,
}: {
  settings: WorkspaceSettings;
  admins: Admin[];
}) {
  const t = useTranslations("settings.ownership");
  const ts = useTranslations("settings");
  const trpc = useTRPC();
  const router = useRouter();
  const hydrated = useHydrated();
  const [target, setTarget] = useState(admins[0]?.userId ?? "");
  const [confirmKey, setConfirmKey] = useState("");
  const [outcome, setOutcome] = useState<"mismatch" | "gone" | "failed" | null>(null);
  const [leaving, setLeaving] = useState(false);
  const transfer = useMutation(trpc.workspaces.transferOwnership.mutationOptions());
  const general = `/w/${encodeURIComponent(settings.slug)}/ajustes/general`;

  if (admins.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p>{t("noAdmins")}</p>
        <Link
          href={`/w/${encodeURIComponent(settings.slug)}/ajustes/personas`}
          className={buttonClass("secondary", "self-start")}
        >
          {t("toPeople")}
        </Link>
      </div>
    );
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setOutcome(null);
    try {
      await transfer.mutateAsync({
        workspaceId: settings.workspaceId,
        toUserId: target,
        confirmKey,
      });
      setLeaving(true);
      window.location.assign(general);
    } catch (error) {
      const { code, reason } = apiError(error);
      if (reason === "key_mismatch") setOutcome("mismatch");
      else if (reason === "target_not_admin" || code === "NOT_FOUND") {
        setOutcome("gone");
        router.refresh();
      } else setOutcome("failed");
    }
  }

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
      <p>{t("intro")}</p>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-semibold">{t("target")}</legend>
        {admins.map((admin) => (
          <label key={admin.userId} className="flex min-h-11 items-center gap-3">
            <input
              type="radio"
              name="destino"
              value={admin.userId}
              checked={target === admin.userId}
              onChange={() => {
                setTarget(admin.userId);
                setOutcome(null);
              }}
              className="accent-primary size-5"
            />
            <span data-user-content className="min-w-0 wrap-anywhere">
              {`${admin.name} · @${admin.handle}`}
            </span>
          </label>
        ))}
      </fieldset>
      {outcome === "gone" ? <FormMessage kind="error">{t("targetGone")}</FormMessage> : null}
      <TextField
        id="propiedad-clave"
        label={t("confirmKey")}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        className="max-w-60"
        value={confirmKey}
        onChange={(event) => {
          setConfirmKey(event.target.value);
          setOutcome(null);
        }}
        error={outcome === "mismatch" ? t("keyMismatch") : undefined}
      />
      {outcome === "failed" ? <FormMessage kind="error">{ts("failed")}</FormMessage> : null}
      <Button
        type="submit"
        variant="destructive"
        className="self-start"
        disabled={transfer.isPending || leaving || target === "" || !hydrated}
      >
        {transfer.isPending || leaving ? t("transferring") : t("transfer")}
      </Button>
    </form>
  );
}
