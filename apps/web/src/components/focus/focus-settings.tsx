"use client";

// `/ajustes/foco` (FLUJO §12): valen desde la siguiente sesión.
import type { FocusSettings } from "@foco/core";
import {
  type FocusSettingsChange,
  MAX_LONG_BREAK_EVERY,
  MAX_SESSION_MINUTES,
} from "@foco/core/focus-forms";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { useTRPC } from "../api/trpc";
import { Button } from "../ui/button";
import { HydratedFields } from "../ui/hydrated-fields";
import { TextField } from "../ui/text-field";

const NUMBERS = [
  ["focusMinutes", MAX_SESSION_MINUTES],
  ["shortBreakMinutes", MAX_SESSION_MINUTES],
  ["longBreakMinutes", MAX_SESSION_MINUTES],
  ["longBreakEvery", MAX_LONG_BREAK_EVERY],
] as const;
const SWITCHES = ["autoStartBreak", "autoStartFocus", "sound"] as const;
type NumberField = (typeof NUMBERS)[number][0];

const asText = (settings: FocusSettings) =>
  Object.fromEntries(NUMBERS.map(([field]) => [field, String(settings[field])])) as Record<
    NumberField,
    string
  >;
const asSwitches = ({ autoStartBreak, autoStartFocus, sound }: FocusSettings) => ({
  autoStartBreak,
  autoStartFocus,
  sound,
});

export function FocusSettingsForm({ initial }: { initial: FocusSettings }) {
  const t = useTranslations("focusSettings");
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const update = useMutation(trpc.focus.updateSettings.mutationOptions());
  /** Lo último que dijo el servidor: solo se envía lo que se cambió, para no deshacer lo que otra
   * pestaña o el CLI guardaran entretanto. */
  const [saved, setSaved] = useState(initial);
  const [values, setValues] = useState(() => asText(initial));
  const [switches, setSwitches] = useState(() => asSwitches(initial));
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<"saved" | "failed" | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (update.isPending) return;
    const bad = NUMBERS.filter(([field, max]) => {
      const text = values[field].trim();
      return !/^\d{1,3}$/.test(text) || Number(text) < 1 || Number(text) > max;
    }).map(([field]) => field);
    setInvalid(new Set(bad));
    setResult(null);
    if (bad[0] !== undefined) {
      document.getElementById(`foco-${bad[0]}`)?.focus();
      return;
    }
    const changes: FocusSettingsChange = {};
    for (const [field] of NUMBERS) {
      if (Number(values[field]) !== saved[field]) changes[field] = Number(values[field]);
    }
    for (const field of SWITCHES) {
      if (switches[field] !== saved[field]) changes[field] = switches[field];
    }
    update.mutate(changes, {
      onSuccess: (settings) => {
        setSaved(settings);
        setValues(asText(settings));
        setSwitches(asSwitches(settings));
        setResult("saved");
        void queryClient.invalidateQueries(trpc.focus.pathFilter());
      },
      onError: () => setResult("failed"),
    });
  }

  return (
    <form method="post" noValidate onSubmit={submit} className="flex max-w-xl flex-col gap-4">
      <p className="text-muted-foreground">{t("intro")}</p>
      <HydratedFields>
        {NUMBERS.map(([field, max]) => (
          <TextField
            key={field}
            id={`foco-${field}`}
            label={t(field)}
            inputMode="numeric"
            autoComplete="off"
            maxLength={3}
            value={values[field]}
            onChange={(event) => {
              setValues({ ...values, [field]: event.target.value });
              setResult(null);
            }}
            error={invalid.has(field) ? t("invalid", { max }) : undefined}
          />
        ))}
        <div className="flex flex-col">
          {SWITCHES.map((field) => (
            <label key={field} className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                className="size-5"
                checked={switches[field]}
                onChange={(event) => {
                  setSwitches({ ...switches, [field]: event.target.checked });
                  setResult(null);
                }}
              />
              {t(field)}
            </label>
          ))}
        </div>
      </HydratedFields>
      {result === null ? null : (
        <FormMessage kind={result === "saved" ? "info" : "error"}>{t(result)}</FormMessage>
      )}
      <Button type="submit" className="self-start" aria-disabled={update.isPending}>
        {t(update.isPending ? "saving" : "save")}
      </Button>
    </form>
  );
}
