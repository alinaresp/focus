"use client";

// Entrar (FLUJO §1): email y contraseña. Tras entrar se vuelve a `volver`, ya validada.
import { invitationReturnPath } from "@foco/core/account-forms";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { AccountShell } from "../../components/account/account-shell";
import { SignInFields } from "../../components/account/sign-in-fields";
import { buttonClass } from "../../components/ui/button";

export function SignInForm({ returnPath }: { returnPath: string }) {
  const invitation = invitationReturnPath(returnPath);
  const t = useTranslations("signIn");
  return (
    <AccountShell title={t("title")}>
      <SignInFields
        {...(invitation === null ? {} : { callbackURL: invitation })}
        onSignedIn={() => window.location.assign(returnPath)}
      />
      <Link href="/recuperar" className={buttonClass("ghost", "self-start px-0")}>
        {t("forgot")}
      </Link>
      <p>
        {t("noAccount")}{" "}
        <Link href="/registro" className="text-link underline">
          {t("signUp")}
        </Link>
      </p>
    </AccountShell>
  );
}
