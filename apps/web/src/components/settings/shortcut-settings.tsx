"use client";

// Formulario de /ajustes/atajos: los atajos de una tecla se activan o desactivan y la tecla de
// «Mover a» se reasigna (WCAG 2.1.4). Los de modificador se listan como referencia: no se apagan.
import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { saveShortcutPrefs, useShortcutPrefs, validKey } from "../board/shortcuts";
import { Button } from "../ui/button";
import { TextField } from "../ui/text-field";

export function ShortcutSettings() {
  const t = useTranslations("shortcuts");
  const prefs = useShortcutPrefs();
  const [singleKey, setSingleKey] = useState(prefs.singleKey);
  const [moveKey, setMoveKey] = useState(prefs.moveKey);
  const [state, setState] = useState<"idle" | "saved" | "invalid" | "unsaved">("idle");
  // Lo guardado puede llegar tras hidratar (o cambiar en otra pestaña).
  useEffect(() => {
    setSingleKey(prefs.singleKey);
    setMoveKey(prefs.moveKey);
  }, [prefs]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const key = moveKey.trim().toLowerCase();
    // Desactivar no exige una tecla válida: se conserva la última buena.
    if (singleKey && !validKey(key)) {
      setState("invalid");
      return;
    }
    const saved = saveShortcutPrefs({ singleKey, moveKey: validKey(key) ? key : prefs.moveKey });
    setState(saved ? "saved" : "unsaved");
  }

  return (
    <form method="post" noValidate onSubmit={submit} className="flex max-w-xl flex-col gap-6">
      <p className="text-muted-foreground">{t("intro")}</p>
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
        error={state === "invalid" ? t("moveKeyInvalid") : undefined}
      />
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
