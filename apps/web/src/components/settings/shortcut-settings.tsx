"use client";

// Formulario de /ajustes/atajos: los atajos de una tecla se activan o desactivan y las teclas
// de «Mover a», de editar y de la papelera se reasignan (WCAG 2.1.4). Los de modificador se listan como referencia: no se apagan.
import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { saveShortcutPrefs, useShortcutPrefs, validKey } from "../board/shortcuts";
import { Button } from "../ui/button";
import { HydratedFields } from "../ui/hydrated-fields";
import { TextField } from "../ui/text-field";

export function ShortcutSettings() {
  const t = useTranslations("shortcuts");
  const prefs = useShortcutPrefs();
  const [singleKey, setSingleKey] = useState(prefs.singleKey);
  const [moveKey, setMoveKey] = useState(prefs.moveKey);
  const [editKey, setEditKey] = useState(prefs.editKey);
  const [trashKey, setTrashKey] = useState(prefs.trashKey);
  const [state, setState] = useState<
    | "idle"
    | "saved"
    | "invalidMove"
    | "invalidEdit"
    | "invalidTrash"
    | "repeated"
    | "repeatedTrash"
    | "unsaved"
  >("idle");
  // Lo guardado puede llegar tras hidratar (o cambiar en otra pestaña).
  useEffect(() => {
    setSingleKey(prefs.singleKey);
    setMoveKey(prefs.moveKey);
    setEditKey(prefs.editKey);
    setTrashKey(prefs.trashKey);
  }, [prefs]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const move = moveKey.trim().toLowerCase();
    const edit = editKey.trim().toLowerCase();
    const trash = trashKey.trim().toLowerCase();
    const problem = !validKey(move)
      ? "invalidMove"
      : !validKey(edit)
        ? "invalidEdit"
        : move === edit
          ? "repeated"
          : trash !== "" && !validKey(trash)
            ? "invalidTrash"
            : trash !== "" && (trash === move || trash === edit)
              ? "repeatedTrash"
              : null;
    if (singleKey && problem !== null) {
      setState(problem);
      return;
    }
    // Desactivar no exige teclas válidas: se conservan las últimas buenas.
    const keys = problem === null ? { moveKey: move, editKey: edit, trashKey: trash } : prefs;
    const saved = saveShortcutPrefs({ ...keys, singleKey });
    setState(saved ? "saved" : "unsaved");
  }

  return (
    <form method="post" noValidate onSubmit={submit} className="flex max-w-xl flex-col gap-6">
      <p className="text-muted-foreground">{t("intro")}</p>
      <HydratedFields>
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            checked={singleKey}
            onChange={(event) => {
              setSingleKey(event.target.checked);
              setState("idle");
            }}
            className="size-5"
          />
          {t("singleKey")}
        </label>
        <TextField
          id="atajo-mover"
          label={t("moveKey")}
          hint={t("moveKeyHint")}
          autoComplete="off"
          maxLength={1}
          disabled={!singleKey}
          value={moveKey}
          onChange={(event) => {
            setMoveKey(event.target.value);
            setState("idle");
          }}
          error={state === "invalidMove" ? t("moveKeyInvalid") : undefined}
        />
        <TextField
          id="atajo-editar"
          label={t("editKey")}
          hint={t("moveKeyHint")}
          autoComplete="off"
          maxLength={1}
          disabled={!singleKey}
          value={editKey}
          onChange={(event) => {
            setEditKey(event.target.value);
            setState("idle");
          }}
          error={
            state === "invalidEdit"
              ? t("moveKeyInvalid")
              : state === "repeated"
                ? t("keyRepeated")
                : undefined
          }
        />
        <TextField
          id="atajo-papelera"
          label={t("trashKey")}
          hint={t("trashKeyHint")}
          autoComplete="off"
          maxLength={1}
          disabled={!singleKey}
          value={trashKey}
          onChange={(event) => {
            setTrashKey(event.target.value);
            setState("idle");
          }}
          error={
            state === "invalidTrash"
              ? t("trashKeyInvalid")
              : state === "repeatedTrash"
                ? t("trashKeyRepeated")
                : undefined
          }
        />
      </HydratedFields>
      <div className="flex flex-col gap-2">
        <h2 className="font-semibold">{t("alwaysOn")}</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {(["altLeftRight", "altUpDown", "menu"] as const).map((name) => (
            <div key={name} className="contents">
              <dt>
                <kbd className="bg-muted rounded-control px-2 py-1 font-mono">
                  {t(`keys.${name}`)}
                </kbd>
              </dt>
              <dd>{t(`does.${name}`)}</dd>
            </div>
          ))}
        </dl>
      </div>
      {state === "saved" ? <FormMessage kind="info">{t("saved")}</FormMessage> : null}
      {state === "unsaved" ? <FormMessage kind="error">{t("unsaved")}</FormMessage> : null}
      <Button type="submit" className="self-start">
        {t("save")}
      </Button>
    </form>
  );
}
