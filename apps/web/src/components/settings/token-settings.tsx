"use client";

// `/ajustes/tokens` (FLUJO §13): crear un token, copiar su valor la única vez que se ve y revocarlo.
import type { TokenList, TokenSummary } from "@foco/core";
import { MAX_TOKENS, type Scope, SCOPES, TOKEN_NAME_MAX } from "@foco/core/token-forms";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { apiError } from "../api/errors";
import { useTRPC } from "../api/trpc";
import { Button } from "../ui/button";
import { HydratedFields } from "../ui/hydrated-fields";
import { TextField } from "../ui/text-field";

/** Días hasta caducar que se ofrecen; `null`, sin caducidad. */
const EXPIRIES = [30, 90, 365, null] as const;
const LIST_ID = "tokens-lista";

export function TokenSettings({ initial }: { initial: TokenList }) {
  const t = useTranslations("tokens");
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    ...trpc.tokens.list.queryOptions(),
    initialData: initial,
    // «Último uso» cambia desde la terminal, y otra pestaña pudo crear o revocar: al volver a la página,
    // y a la ventana, se relee.
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const reload = () => queryClient.invalidateQueries(trpc.tokens.list.queryFilter());
  /** Solo aquí, en memoria, hasta que se cierra o se deja la página. */
  const [created, setCreated] = useState<{ name: string; value: string } | null>(null);

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <p className="text-muted-foreground">{t("intro")}</p>
      {created === null ? (
        <NewToken
          onCreated={(token) => {
            setCreated(token);
            void reload();
          }}
        />
      ) : (
        <NewValue
          {...created}
          onDone={() => {
            setCreated(null);
            document.getElementById(LIST_ID)?.focus();
          }}
        />
      )}
      <Tokens list={data} onRevoked={reload} />
    </div>
  );
}

function NewToken({ onCreated }: { onCreated: (token: { name: string; value: string }) => void }) {
  const t = useTranslations("tokens");
  const trpc = useTRPC();
  // El valor no se queda en la caché de mutaciones.
  const create = useMutation(trpc.tokens.create.mutationOptions({ gcTime: 0 }));
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<readonly Scope[]>(["read"]);
  const [expiresInDays, setExpiresInDays] = useState<number | null>(90);
  const [problem, setProblem] = useState<"name" | "scopes" | "too_many" | "failed" | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (create.isPending) return;
    const trimmed = name.trim();
    if (trimmed === "") {
      setProblem("name");
      document.getElementById("token-nombre")?.focus();
      return;
    }
    if (scopes.length === 0) {
      setProblem("scopes");
      document.getElementById("token-read")?.focus();
      return;
    }
    setProblem(null);
    create.mutate(
      { name: trimmed, scopes: [...scopes], expiresInDays },
      {
        onSuccess: ({ token, value }) => onCreated({ name: token.name, value }),
        onError: (error) => {
          const { reason, code } = apiError(error);
          if (reason === "too_many_tokens") setProblem("too_many");
          else setProblem(code === "BAD_REQUEST" ? "name" : "failed");
        },
      },
    );
  }

  return (
    <section aria-labelledby="token-nuevo" className="flex flex-col gap-4">
      <h2 id="token-nuevo" className="text-xl font-semibold">
        {t("newTitle")}
      </h2>
      <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-4">
        <HydratedFields>
          <TextField
            id="token-nombre"
            label={t("name")}
            hint={t("nameHint")}
            autoComplete="off"
            maxLength={TOKEN_NAME_MAX}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setProblem(null);
            }}
            error={problem === "name" ? t("nameInvalid", { max: TOKEN_NAME_MAX }) : undefined}
          />
          <fieldset
            aria-describedby={problem === "scopes" ? "token-scopes-error" : undefined}
            className="flex flex-col gap-1"
          >
            <legend className="text-sm font-semibold">{t("scopes")}</legend>
            {SCOPES.map((scope) => (
              <label key={scope} className="flex min-h-11 items-center gap-3">
                <input
                  id={`token-${scope}`}
                  type="checkbox"
                  className="size-5 shrink-0"
                  checked={scopes.includes(scope)}
                  onChange={(event) => {
                    setScopes(
                      SCOPES.filter((one) =>
                        one === scope ? event.target.checked : scopes.includes(one),
                      ),
                    );
                    setProblem(null);
                  }}
                />
                {t(`scopeHelp.${scope}`)}
              </label>
            ))}
            <p id="token-scopes-error" aria-live="polite" className="text-destructive-text text-sm">
              {problem === "scopes" ? t("scopesInvalid") : null}
            </p>
          </fieldset>
          <div className="flex flex-col gap-1">
            <label htmlFor="token-caducidad" className="text-sm font-semibold">
              {t("expiry")}
            </label>
            <select
              id="token-caducidad"
              value={expiresInDays ?? "nunca"}
              onChange={(event) =>
                setExpiresInDays(event.target.value === "nunca" ? null : Number(event.target.value))
              }
              className="border-input bg-card min-h-12 self-start rounded-control border px-3"
            >
              {EXPIRIES.map((days) => (
                <option key={days ?? "nunca"} value={days ?? "nunca"}>
                  {days === null ? t("noExpiry") : t("inDays", { days })}
                </option>
              ))}
            </select>
          </div>
        </HydratedFields>
        {problem === "failed" || problem === "too_many" ? (
          <FormMessage kind="error">
            {problem === "failed" ? t("failed") : t("tooMany", { max: MAX_TOKENS })}
          </FormMessage>
        ) : null}
        <Button type="submit" className="self-start" aria-disabled={create.isPending}>
          {t(create.isPending ? "creating" : "create")}
        </Button>
      </form>
    </section>
  );
}

function NewValue({ name, value, onDone }: { name: string; value: string; onDone: () => void }) {
  const t = useTranslations("tokens");
  const [status, setStatus] = useState<"copied" | "copyFailed" | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  async function copy() {
    setStatus(null);
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("copyFailed");
      document.querySelector<HTMLInputElement>("#token-valor")?.select();
    }
  }
  return (
    <section
      aria-labelledby="token-creado"
      className="border-border bg-card flex flex-col gap-4 rounded-surface border p-4"
    >
      <h2
        id="token-creado"
        ref={title}
        tabIndex={-1}
        className="text-xl font-semibold wrap-anywhere"
      >
        {t("createdTitle", { name })}
      </h2>
      <p>{t("createdHelp")}</p>
      <TextField
        id="token-valor"
        label={t("value")}
        readOnly
        value={value}
        spellCheck={false}
        autoComplete="off"
        onFocus={(event) => event.target.select()}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void copy()}>
          <Copy aria-hidden="true" className="size-5" />
          {t("copy")}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          {t("done")}
        </Button>
        <output className="text-sm">{status === null ? null : t(status)}</output>
      </div>
    </section>
  );
}

function Tokens({ list, onRevoked }: { list: TokenList; onRevoked: () => Promise<void> }) {
  const t = useTranslations("tokens");
  const trpc = useTRPC();
  const revoke = useMutation(trpc.tokens.revoke.mutationOptions());
  const [confirming, setConfirming] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  // Un botón da paso al otro: el foco lo sigue en vez de perderse.
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (focusNext.current === null) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  }, [confirming]);
  function ask(tokenId: string) {
    focusNext.current = `mantener-${tokenId}`;
    setConfirming(tokenId);
  }
  function keep(tokenId: string) {
    focusNext.current = `revocar-${tokenId}`;
    setConfirming(null);
  }

  function confirm(token: TokenSummary) {
    if (revoke.isPending) return;
    setNotice(null);
    revoke.mutate(
      { tokenId: token.tokenId },
      {
        onSuccess: async () => {
          await onRevoked();
          setConfirming(null);
          setNotice({ kind: "info", text: t("revoked", { name: token.name }) });
          // Su fila se va: el foco pasa a la lista.
          document.getElementById(LIST_ID)?.focus();
        },
        onError: () => setNotice({ kind: "error", text: t("revokeFailed") }),
      },
    );
  }

  return (
    <section aria-labelledby={LIST_ID} className="flex flex-col gap-4">
      <h2 id={LIST_ID} tabIndex={-1} className="text-xl font-semibold">
        {t("listTitle")}
      </h2>
      <div aria-live="polite">
        {notice === null ? null : <FormMessage kind={notice.kind}>{notice.text}</FormMessage>}
      </div>
      {list.tokens.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.tokens.map((token) => (
            <li
              key={token.tokenId}
              className="border-border flex flex-col gap-2 border-b pb-3 sm:flex-row sm:items-center"
            >
              <TokenDetails token={token} timeZone={list.timeZone} />
              {confirming === token.tokenId ? (
                <div className="flex flex-col gap-2">
                  <p className="wrap-anywhere">{t("revokeConfirm", { name: token.name })}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="destructive"
                      aria-disabled={revoke.isPending}
                      onClick={() => confirm(token)}
                    >
                      {t("revokeYes")}
                    </Button>
                    <Button
                      id={`mantener-${token.tokenId}`}
                      variant="secondary"
                      // Enviada, ya no se puede echar atrás.
                      disabled={revoke.isPending}
                      onClick={() => keep(token.tokenId)}
                    >
                      {t("cancel")}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="ghost"
                  id={`revocar-${token.tokenId}`}
                  className="text-destructive-text! -ml-4 self-start sm:ml-0"
                  aria-label={t("revokeNamed", { name: token.name })}
                  onClick={() => ask(token.tokenId)}
                >
                  {t("revoke")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TokenDetails({ token, timeZone }: { token: TokenSummary; timeZone: string }) {
  const t = useTranslations("tokens");
  const format = useFormatter();
  const day = (at: string) => format.dateTime(new Date(at), { dateStyle: "long", timeZone });
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="font-semibold wrap-anywhere" data-user-content>
        {token.name}
      </span>
      <span className="text-muted-foreground font-mono text-xs" data-user-content>
        {`${token.prefix}…`}
      </span>
      <span className="text-muted-foreground flex flex-wrap gap-x-3 text-sm">
        {token.scopes.map((scope) => (
          <span key={scope}>{t(`scope.${scope}`)}</span>
        ))}
      </span>
      <span className="text-muted-foreground flex flex-wrap gap-x-3 text-sm">
        <span>
          {token.lastUsedAt === null
            ? t("neverUsed")
            : t("lastUsed", { date: day(token.lastUsedAt) })}
        </span>
        {token.expired ? (
          <span className="bg-destructive-soft text-on-destructive-soft rounded-control px-2">
            {t("expired")}
          </span>
        ) : (
          <span>
            {token.expiresAt === null
              ? t("noExpiry")
              : t("expires", { date: day(token.expiresAt) })}
          </span>
        )}
      </span>
    </div>
  );
}
