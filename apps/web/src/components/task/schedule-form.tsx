"use client";

// Fechas (con «Añadir hora» opcional) y estimación. Se guardan juntas con un botón y no al vuelo:
// un selector de fecha avisa de cada cifra tecleada, y el inicio y el vencimiento se validan a la vez.
import type { TaskDetail } from "@foco/core";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { formatDay } from "../board/format";
import { Button } from "../ui/button";
import { TextField } from "../ui/text-field";
import { useProblemText } from "./problems";
import { useUnsaved } from "./unsaved";
import type { Save } from "./use-task";

export type ScheduleChanges = Partial<
  Pick<TaskDetail, "startDate" | "startTime" | "dueDate" | "dueTime" | "estimateMinutes">
>;

/** Lo escrito. La hora, `null` si no se ha añadido y vacía si se añadió y está por rellenar. */
interface Draft {
  startDate: string;
  startTime: string | null;
  dueDate: string;
  dueTime: string | null;
  estimate: string;
}

const draftOf = (task: TaskDetail): Draft => ({
  startDate: task.startDate ?? "",
  startTime: task.startTime,
  dueDate: task.dueDate ?? "",
  dueTime: task.dueTime,
  estimate: task.estimateMinutes === null ? "" : String(task.estimateMinutes),
});

/** Lo que cambia de verdad respecto a lo guardado: solo eso se envía, para no deshacer lo que otra
 * persona haya guardado en los demás campos mientras tanto. Sin su día, una hora se borra con él. */
function changesOf(values: Draft, task: TaskDetail): ScheduleChanges {
  const day = (value: string) => (value === "" ? null : value);
  const hour = (date: string, time: string | null) =>
    date === "" || time === null || time === "" ? null : time.slice(0, 5);
  const estimate = values.estimate.trim();
  const wanted: Required<ScheduleChanges> = {
    startDate: day(values.startDate),
    startTime: hour(values.startDate, values.startTime),
    dueDate: day(values.dueDate),
    dueTime: hour(values.dueDate, values.dueTime),
    estimateMinutes: estimate === "" ? null : Number(estimate),
  };
  return Object.fromEntries(
    Object.entries(wanted).filter(([name, value]) => value !== task[name as keyof ScheduleChanges]),
  );
}

export function ScheduleForm({
  task,
  save,
  send,
}: {
  task: TaskDetail;
  save: Save;
  send: (changes: ScheduleChanges) => Promise<unknown>;
}) {
  const t = useTranslations("task");
  const problemText = useProblemText();
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<Partial<Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  // Lo tocado, sobre lo guardado: un campo sin tocar sigue al servidor.
  const values: Draft = { ...draftOf(task), ...draft };
  const changes = changesOf(values, task);
  const dirty = Object.keys(changes).length > 0;
  useUnsaved(dirty);

  function edit(next: Partial<Draft>) {
    if (busy) return;
    // Lo que vuelve a su valor deja de estar tocado: sigue otra vez al servidor.
    const stored = draftOf(task);
    setDraft((current) =>
      Object.fromEntries(
        Object.entries({ ...current, ...next }).filter(
          ([name, value]) => value !== stored[name as keyof Draft],
        ),
      ),
    );
    setError(null);
    setSaved(false);
  }

  /** Los botones desaparecen al cerrar: el foco pasa al primer campo. */
  function done() {
    setDraft({});
    setError(null);
    form.current?.querySelector("input")?.focus();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !dirty) return;
    // Una fecha a medio escribir llega vacía: guardarla borraría la que había.
    const inputs = [...(form.current?.querySelectorAll("input") ?? [])];
    if (inputs.some((input) => input.validity.badInput)) {
      setError(t("dateIncomplete"));
      return;
    }
    if (!/^\d{0,5}$/.test(values.estimate.trim())) {
      setError(t("estimateInvalid"));
      return;
    }
    setBusy(true);
    const reason = await save(() => send(changes));
    setBusy(false);
    if (reason !== null) {
      setError(problemText(reason, t("scheduleInvalid")));
      return;
    }
    done();
    setSaved(true);
  }

  const moment = (name: "start" | "due") => {
    const date = values[`${name}Date`];
    const time = values[`${name}Time`];
    return (
      <div className="flex flex-wrap items-start gap-2">
        <TextField
          id={`${id}-${name}`}
          type="date"
          label={t(`${name}Date`)}
          max="9999-12-31"
          value={date}
          onChange={(event) => edit({ [`${name}Date`]: event.target.value })}
        />
        {time !== null && date !== "" ? (
          <>
            <TextField
              id={`${id}-${name}-hora`}
              type="time"
              label={t(`${name}Time`)}
              value={time}
              onChange={(event) => edit({ [`${name}Time`]: event.target.value })}
            />
            <Button
              variant="ghost"
              className="mt-6"
              aria-label={t(`${name}TimeRemove`)}
              onClick={() => {
                edit({ [`${name}Time`]: null });
                document.getElementById(`${id}-${name}`)?.focus();
              }}
            >
              {t("removeTime")}
            </Button>
          </>
        ) : date === "" ? null : (
          <Button
            variant="ghost"
            className="mt-6"
            aria-label={t(`${name}TimeAdd`)}
            onClick={() => {
              edit({ [`${name}Time`]: "" });
              requestAnimationFrame(() => document.getElementById(`${id}-${name}-hora`)?.focus());
            }}
          >
            {t("addTime")}
          </Button>
        )}
      </div>
    );
  };

  return (
    <form
      ref={form}
      method="post"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-1"
      aria-label={t("schedule")}
    >
      {moment("start")}
      {moment("due")}
      <TextField
        id={`${id}-estimacion`}
        label={t("estimate")}
        inputMode="numeric"
        autoComplete="off"
        className="max-w-48"
        value={values.estimate}
        onChange={(event) => edit({ estimate: event.target.value })}
      />
      {error === null ? null : <FormMessage kind="error">{error}</FormMessage>}
      <output className="text-muted-foreground text-sm">
        {saved && !dirty ? t("scheduleSaved") : null}
      </output>
      {dirty ? (
        <div className="flex flex-wrap gap-2">
          <Button type="submit" aria-disabled={busy}>
            {busy ? t("saving") : t("saveSchedule")}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              if (!busy) done();
            }}
          >
            {t("discard")}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/** Fechas y estimación para quien solo lee; nada si no hay ninguna. */
export function ScheduleText({ task }: { task: TaskDetail }) {
  const t = useTranslations("task");
  const rows = [
    task.startDate === null
      ? null
      : { label: t("startDate"), value: formatDay(task.startDate, task.startTime) },
    task.dueDate === null
      ? null
      : { label: t("dueDate"), value: formatDay(task.dueDate, task.dueTime) },
    task.estimateMinutes === null
      ? null
      : { label: t("estimate"), value: String(task.estimateMinutes) },
  ].filter((row) => row !== null);
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="font-semibold">{row.label}</dt>
          <dd data-user-content>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
