"use client";

// Menú de la cuenta (DESIGN-SYSTEM §5): quién ha entrado, sus ajustes y «Cerrar sesión». Al pie de la
// barra lateral, con el nombre; en la de iconos y en la barra superior del móvil, solo el avatar.
import type { AccountSummary } from "@foco/core";
import { LogOut, UserRoundCog } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useCallback, useId, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { toSignIn, useSignOut } from "../account/use-sign-out";
import { Avatar } from "../settings/avatar";
import { useEscape } from "./use-escape";

const itemClass =
  "flex min-h-11 w-full items-center gap-2 rounded-control px-2 text-left text-sm hover:bg-muted";

/** Dónde está el botón decide hacia dónde se abre. */
const PANEL = {
  sidebar: "bottom-full left-0 mb-1 w-full",
  rail: "bottom-0 left-14 w-64",
  header: "top-full right-0 mt-1 w-64",
} as const;

export function AccountMenu({
  account,
  place,
}: {
  account: Pick<AccountSummary, "name" | "handle" | "image">;
  place: keyof typeof PANEL;
}) {
  const t = useTranslations("shell");
  const ts = useTranslations("account.signOut");
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const { state, signOut } = useSignOut(toSignIn);
  useEscape(
    open ? "account" : null,
    useCallback(() => {
      setOpen(false);
      trigger.current?.focus();
    }, []),
  );
  const label = t("accountMenu", { name: account.name });
  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        title={place === "sidebar" ? undefined : label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        className={`flex items-center gap-2 rounded-control hover:bg-muted ${
          place === "sidebar" ? "min-h-12 w-full px-2 text-left" : "size-11 justify-center"
        }`}
      >
        <Avatar name={account.name} image={account.image} size="small" />
        {place === "sidebar" ? (
          <span
            aria-hidden="true"
            className="min-w-0 flex-1 truncate text-sm font-semibold"
            data-user-content
          >
            {account.name}
          </span>
        ) : null}
        <span className="sr-only">{label}</span>
      </button>
      <div
        id={panelId}
        hidden={!open}
        className={`appear border-border bg-card absolute z-30 rounded-control border p-1 ${PANEL[place]}`}
      >
        <p className="px-2 py-1 text-sm wrap-anywhere" data-user-content>
          <span className="font-semibold">{account.name}</span>{" "}
          <span className="text-muted-foreground">{`@${account.handle}`}</span>
        </p>
        <ul>
          <li>
            <Link href="/ajustes/cuenta" className={itemClass} onClick={() => setOpen(false)}>
              <UserRoundCog aria-hidden="true" className="size-5" />
              {t("accountSettings")}
            </Link>
          </li>
          <li>
            <button
              type="button"
              className={itemClass}
              aria-disabled={state === "pending"}
              onClick={() => void signOut()}
            >
              <LogOut aria-hidden="true" className="size-5" />
              {ts(state === "pending" ? "pending" : "action")}
            </button>
          </li>
        </ul>
        {state === "failed" ? <FormMessage kind="error">{ts("failed")}</FormMessage> : null}
      </div>
    </div>
  );
}
