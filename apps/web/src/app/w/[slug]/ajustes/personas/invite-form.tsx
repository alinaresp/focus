"use client";

// Invitar al workspace (FLUJO §3): email y rol (Miembro o Administrador). Invitar como guest se
// hace desde el recurso compartido (flujo 17), no aquí.
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useHydrated } from "../../../../../components/account/use-hydrated";
import { apiError } from "../../../../../components/api/errors";
import { useTRPC } from "../../../../../components/api/trpc";
import { Button } from "../../../../../components/ui/button";
import { TextField } from "../../../../../components/ui/text-field";

export function InviteForm({
  workspaceId,
  onNotice,
}: {
  workspaceId: string;
  onNotice: (notice: { kind: "info" | "error"; text: string } | null) => void;
}) {
  const t = useTranslations("settings.people");
  const ts = useTranslations("settings");
  const tr = useTranslations("roles");
  const trpc = useTRPC();
  const router = useRouter();
  const hydrated = useHydrated();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [emailError, setEmailError] = useState<"invalid" | "member" | null>(null);
  const invite = useMutation(trpc.invitations.create.mutationOptions());

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    onNotice(null);
    setEmailError(null);
    const sent = email.trim();
    try {
      const result = await invite.mutateAsync({ workspaceId, email: sent, role });
      const delivered = result.outcome === "granted" || result.emailSent;
      onNotice({
        kind: delivered ? "info" : "error",
        text: delivered ? t("invited", { email: sent }) : t("invitedNoEmail", { email: sent }),
      });
      setEmail("");
      router.refresh();
    } catch (error) {
      const { reason } = apiError(error);
      if (reason === "email_invalid") setEmailError("invalid");
      else if (reason === "already_member") setEmailError("member");
      else onNotice({ kind: "error", text: ts("failed") });
    }
  }

  return (
    <section aria-labelledby="personas-invitar" className="flex flex-col gap-4">
      <h2 id="personas-invitar" className="text-xl font-semibold">
        {t("inviteTitle")}
      </h2>
      <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <TextField
          id="invitar-email"
          type="email"
          label={t("email")}
          autoComplete="off"
          value={email}
          readOnly={invite.isPending}
          onChange={(event) => {
            setEmail(event.target.value);
            setEmailError(null);
          }}
          error={
            emailError === "invalid"
              ? t("emailInvalid")
              : emailError === "member"
                ? t("alreadyMember")
                : undefined
          }
        />
        <fieldset className="flex flex-col gap-2" disabled={!hydrated}>
          <legend className="text-sm font-semibold">{t("inviteRole")}</legend>
          <div className="flex flex-wrap gap-4">
            {(["member", "admin"] as const).map((option) => (
              <label key={option} className="flex min-h-11 items-center gap-2">
                <input
                  type="radio"
                  name="rol"
                  value={option}
                  checked={role === option}
                  onChange={() => setRole(option)}
                  className="size-5"
                />
                {tr(option)}
              </label>
            ))}
          </div>
        </fieldset>
        <Button type="submit" className="self-start" disabled={invite.isPending || !hydrated}>
          {invite.isPending ? t("inviting") : t("invite")}
        </Button>
      </form>
    </section>
  );
}
