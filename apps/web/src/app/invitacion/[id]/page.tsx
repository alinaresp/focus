// Aceptar una invitación (FLUJO §4). Sin sesión: crear la cuenta con el email fijado (o entrar) y,
// tras verificar, el inicio trae de vuelta aquí (FLUJO, inicio tras entrar). Con la sesión del
// email invitado: aceptar. Con otra: el aviso y cerrar sesión. Inválida: el mensaje.
import type { InvitationAccess } from "@foco/core";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { AccountShell } from "../../../components/account/account-shell";
import { SignOutButton } from "../../../components/account/sign-out-button";
import { buttonClass } from "../../../components/ui/button";
import { loadFromApi } from "../../../server/api";
import { SignUpForm } from "../../registro/sign-up-form";
import { AcceptInvitation } from "./accept-invitation";
import { OpenWorkspace } from "./open-workspace";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("invitation");
  // Sin Referer: el id del enlace es la llave de la invitación.
  return { title: t("pageTitle"), referrer: "no-referrer", robots: { index: false } };
}

export default async function InvitationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getTranslations("invitation");
  const preview = await loadFromApi((api) =>
    // Un id que no puede existir no llega a la API (que lo rechazaría con 400): no es válida.
    id.length > 64
      ? Promise.resolve({ state: "invalid" } as const)
      : api.invitations.preview({ invitationId: id }),
  );

  if (preview.state === "invalid") {
    return (
      <AccountShell title={t("invalidTitle")}>
        <p>{t("invalidBody")}</p>
        <Link href="/" className={buttonClass("secondary")}>
          {t("toHome")}
        </Link>
      </AccountShell>
    );
  }
  if (preview.state === "otherAccount") {
    return (
      <AccountShell title={t("otherTitle")}>
        <p>{t("otherBody")}</p>
        <SignOutButton stay />
      </AccountShell>
    );
  }
  if (preview.state === "accepted") {
    return (
      <AccountShell title={t("acceptedTitle", { workspace: preview.workspaceName })}>
        {preview.guest ? (
          <Link href="/compartido" className={buttonClass("primary")}>
            {t("toShared")}
          </Link>
        ) : (
          <OpenWorkspace workspaceId={preview.workspaceId} />
        )}
        <Link href="/" className={buttonClass("secondary")}>
          {t("toHome")}
        </Link>
      </AccountShell>
    );
  }

  const title = t("title", { inviter: preview.inviterName, workspace: preview.workspaceName });
  const access = <p>{accessText(t, preview.access)}</p>;
  if (preview.viewer === "invitee") {
    return (
      <AccountShell title={title}>
        {access}
        <AcceptInvitation invitationId={id} />
      </AccountShell>
    );
  }
  // En minúsculas: la misma invitación con otra grafía también vuelve aquí tras verificar.
  const here = `/invitacion/${encodeURIComponent(id.toLowerCase())}`;
  return (
    <SignUpForm
      invited={{
        email: preview.email,
        title,
        intro: (
          <>
            {access}
            <p className="text-muted-foreground">{t("createIntro")}</p>
          </>
        ),
        submit: t("submit"),
        haveAccount: t("haveAccount"),
        signIn: t("signIn"),
        signInHref: `/entrar?volver=${encodeURIComponent(here)}`,
        returnPath: here,
      }}
    />
  );
}

type Translate = Awaited<ReturnType<typeof getTranslations<"invitation">>>;

function accessText(t: Translate, access: InvitationAccess): string {
  if (access.kind === "role") return t(`access.${access.role}`);
  return t(`access.${access.resourceType}.${access.level}`);
}
