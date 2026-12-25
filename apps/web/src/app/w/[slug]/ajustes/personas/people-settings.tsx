"use client";

// Personas del workspace. Vista de gestión (owner y admin): nombre, handle, email, rol, grants e
// invitaciones, con sus acciones. Vista básica (member): nombre, handle y avatar, sin acciones
// (can.member-sees-handles-not-emails). Qué vista llega lo decide `core`.
import type { PeopleList, WorkspaceSettings } from "@foco/core";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FormMessage } from "../../../../../components/account/account-shell";
import { useHydrated } from "../../../../../components/account/use-hydrated";
import { useTRPC } from "../../../../../components/api/trpc";
import { Avatar } from "../../../../../components/settings/avatar";
import { Button } from "../../../../../components/ui/button";
import { useFocusReturn } from "../../../../../components/ui/use-focus-return";
import { InviteForm } from "./invite-form";

type Managed = Extract<PeopleList, { view: "manage" }>;

export function PeopleSettings({
  settings,
  list,
}: {
  settings: WorkspaceSettings;
  list: PeopleList;
}) {
  const t = useTranslations("settings.people");
  if (list.view === "basic") {
    return (
      <section aria-labelledby="personas-lista" className="flex flex-col gap-4">
        <h2 id="personas-lista" className="text-xl font-semibold">
          {t("listTitle")}
        </h2>
        <ul className="flex flex-col gap-3">
          {list.people.map((person) => (
            <li key={person.userId} className="flex items-center gap-3">
              <Avatar name={person.name} image={person.image} />
              <div className="flex min-w-0 flex-col">
                <span className="font-semibold wrap-anywhere" data-user-content>
                  {person.name}
                </span>
                <span className="text-muted-foreground text-sm" data-user-content>
                  {`@${person.handle}`}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  return <ManagePeople settings={settings} list={list} />;
}

function ManagePeople({ settings, list }: { settings: WorkspaceSettings; list: Managed }) {
  const t = useTranslations("settings.people");
  const ts = useTranslations("settings");
  const tr = useTranslations("roles");
  const trpc = useTRPC();
  const router = useRouter();
  const [notice, setNotice] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const changeRole = useMutation(trpc.people.changeRole.mutationOptions());
  const remove = useMutation(trpc.people.remove.mutationOptions());
  const resend = useMutation(trpc.invitations.resend.mutationOptions());
  const cancel = useMutation(trpc.invitations.cancel.mutationOptions());
  const busy = changeRole.isPending || remove.isPending || resend.isPending || cancel.isPending;
  // Con el formateador de next-intl: la misma zona (la de la configuración) en servidor y navegador.
  const format = useFormatter();
  const focus = useFocusReturn(list);
  const keepButton = useRef<HTMLButtonElement>(null);
  // Al pedir confirmación, el foco va a lo que no quita a nadie.
  useEffect(() => {
    if (confirming !== null) keepButton.current?.focus();
  }, [confirming]);

  /** Ejecuta una acción y deja su aviso; `done` puede decidir según la respuesta. `back`: quién recibe
   * el foco, el primero que siga ahí. */
  async function run<T>(
    back: readonly string[],
    action: () => Promise<T>,
    done: string | ((result: T) => { kind: "info" | "error"; text: string }),
  ) {
    setNotice(null);
    focus.done(...back);
    try {
      const result = await action();
      setNotice(typeof done === "string" ? { kind: "info", text: done } : done(result));
    } catch {
      setNotice({ kind: "error", text: ts("failed") });
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-8">
      <div aria-live="polite">
        {notice === null ? null : <FormMessage kind={notice.kind}>{notice.text}</FormMessage>}
      </div>

      <section aria-labelledby="personas-lista" className="flex flex-col gap-4">
        <h2 id="personas-lista" tabIndex={-1} className="text-xl font-semibold">
          {t("listTitle")}
        </h2>
        <ul className="flex flex-col gap-4">
          {list.people.map((person) => (
            <li
              key={person.userId}
              className="border-border flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={person.name} image={person.image} />
                <div className="flex min-w-0 flex-col">
                  <span className="font-semibold wrap-anywhere" data-user-content>
                    {person.name}
                  </span>
                  <span className="text-muted-foreground text-sm wrap-anywhere" data-user-content>
                    {`@${person.handle} · ${person.email}`}
                  </span>
                  {person.grants.length > 0 ? (
                    <ul className="text-muted-foreground text-sm">
                      {person.grants.map((grant) => (
                        <li key={`${grant.resourceType}:${grant.resourceId}`}>
                          {t(`grants.${grant.resourceType}.${grant.level}`)}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {person.role !== "owner" ? (
                  <RoleControl
                    // Si el rol cambia (otra persona lo cambió y la página se refrescó), la
                    // elección pendiente se descarta: nunca se aplica sobre un rol que no se vio.
                    key={person.role}
                    id={`rol-${person.userId}`}
                    name={person.name}
                    role={person.role}
                    hasGrants={person.grants.length > 0}
                    disabled={busy}
                    onChange={(role) =>
                      void run(
                        [`rol-${person.userId}`, "personas-lista"],
                        () =>
                          changeRole.mutateAsync({
                            workspaceId: settings.workspaceId,
                            userId: person.userId,
                            role,
                          }),
                        t("roleChanged", { name: person.name }),
                      )
                    }
                  />
                ) : (
                  <span className="font-semibold">{tr(person.role)}</span>
                )}
                {person.role === "owner" ? null : confirming === person.userId ? (
                  <div className="flex flex-col gap-2">
                    <p id={`aviso-${person.userId}`}>{t("removeConfirm", { name: person.name })}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="destructive"
                        disabled={busy}
                        onClick={() => {
                          setConfirming(null);
                          void run(
                            [`quitar-${person.userId}`, "personas-lista"],
                            () =>
                              remove.mutateAsync({
                                workspaceId: settings.workspaceId,
                                userId: person.userId,
                              }),
                            t("removed", { name: person.name }),
                          );
                        }}
                      >
                        {t("removeYes")}
                      </Button>
                      <Button
                        ref={keepButton}
                        variant="secondary"
                        aria-describedby={`aviso-${person.userId}`}
                        onClick={() => {
                          focus.cancelled(`quitar-${person.userId}`);
                          setConfirming(null);
                        }}
                      >
                        {t("cancel")}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    id={`quitar-${person.userId}`}
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setConfirming(person.userId)}
                  >
                    {t("remove")}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <InviteForm workspaceId={settings.workspaceId} onNotice={setNotice} />

      <section aria-labelledby="personas-pendientes" className="flex flex-col gap-4">
        <h2 id="personas-pendientes" tabIndex={-1} className="text-xl font-semibold">
          {t("pendingTitle", { count: list.invitations.length })}
        </h2>
        {list.invitations.length === 0 ? (
          <p className="text-muted-foreground">{t("noPending")}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {list.invitations.map((invitation) => (
              <li
                key={invitation.invitationId}
                className="border-border flex flex-col gap-2 border-b pb-3 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold break-all" data-user-content>
                    {invitation.email}
                  </span>
                  <span className="text-muted-foreground flex flex-wrap gap-x-3 text-sm">
                    <span>
                      {tr(
                        invitation.role === "admin"
                          ? "admin"
                          : invitation.role === "guest"
                            ? "guest"
                            : "member",
                      )}
                    </span>
                    {invitation.expired ? (
                      <span className="bg-destructive-soft text-on-destructive-soft rounded-control px-2">
                        {t("expired")}
                      </span>
                    ) : (
                      <span>
                        {t("expires", {
                          date: format.dateTime(new Date(invitation.expiresAt), {
                            dateStyle: "long",
                          }),
                        })}
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    id={`reenviar-${invitation.invitationId}`}
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        [`reenviar-${invitation.invitationId}`, "personas-pendientes"],
                        () =>
                          resend.mutateAsync({
                            workspaceId: settings.workspaceId,
                            invitationId: invitation.invitationId,
                          }),
                        (result) =>
                          result.emailSent
                            ? { kind: "info", text: t("resent", { email: invitation.email }) }
                            : {
                                kind: "error",
                                text: t("resentNoEmail", { email: invitation.email }),
                              },
                      )
                    }
                  >
                    {t("resend")}
                  </Button>
                  <Button
                    id={`cancelar-${invitation.invitationId}`}
                    variant="ghost"
                    className="text-destructive-text"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        [`cancelar-${invitation.invitationId}`, "personas-pendientes"],
                        () =>
                          cancel.mutateAsync({
                            workspaceId: settings.workspaceId,
                            invitationId: invitation.invitationId,
                          }),
                        t("canceled", { email: invitation.email }),
                      )
                    }
                  >
                    {t("cancelInvitation")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/**
 * Rol de una persona: elegir no cambia nada; «Cambiar rol» lo aplica. Así ni las flechas del
 * teclado sobre el select cambian un rol por accidente, y quien deja de ser guest (y pierde sus
 * grants) lo ve avisado antes.
 */
function RoleControl({
  id,
  name,
  role,
  hasGrants,
  disabled,
  onChange,
}: {
  id: string;
  name: string;
  role: "admin" | "member" | "guest";
  hasGrants: boolean;
  disabled: boolean;
  onChange: (role: "admin" | "member" | "guest") => void;
}) {
  const t = useTranslations("settings.people");
  const tr = useTranslations("roles");
  const hydrated = useHydrated();
  const [chosen, setChosen] = useState(role);
  const changed = chosen !== role;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <select
          id={id}
          aria-label={t("role", { name })}
          value={chosen}
          disabled={disabled || !hydrated}
          onChange={(event) => setChosen(event.target.value as typeof role)}
          className="border-input bg-card min-h-12 rounded-control border px-3 md:min-h-11"
        >
          <option value="admin">{tr("admin")}</option>
          <option value="member">{tr("member")}</option>
          <option value="guest">{tr("guest")}</option>
        </select>
        {changed ? (
          <Button variant="secondary" disabled={disabled} onClick={() => onChange(chosen)}>
            {t("changeRole")}
          </Button>
        ) : null}
      </div>
      {changed && role === "guest" && hasGrants ? (
        <p className="text-destructive-text text-sm">{t("grantsLost")}</p>
      ) : null}
    </div>
  );
}
