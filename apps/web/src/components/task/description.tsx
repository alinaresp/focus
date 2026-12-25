"use client";

// Descripción en Markdown: se lee pintada y se edita como texto, con vista previa igual que como
// quedará (el mismo componente sanitizado).
import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { Button } from "../ui/button";
import { Markdown } from "./markdown";
import { useProblemText } from "./problems";
import { useUnsaved } from "./unsaved";
import { SectionHeading } from "./section-heading";

function useMarkdownLabels() {
  const t = useTranslations("task.markdown");
  return useMemo(
    () => ({
      footnotes: t("footnotes"),
      back: t("back"),
      done: t("done"),
      pending: t("pending"),
    }),
    [t],
  );
}

export function Description({
  value,
  enabled,
  onSave,
}: {
  value: string;
  enabled: boolean;
  /** `from`: la descripción que se reemplaza, tal como la ha visto quien guarda. */
  onSave: (text: string, from: string) => Promise<string | null>;
}) {
  const t = useTranslations("task");
  const problemText = useProblemText();
  const labels = useMarkdownLabels();
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  /** La que se reemplaza al guardar: la que había al empezar a editar o, si resulta que ya es otra, la
   * que se enseña en su lugar. Esa no cambia sola: solo se pisa lo que quien edita ha visto. */
  const [from, setFrom] = useState("");
  /** Se está enseñando `from` porque no es la del principio. */
  const [changed, setChanged] = useState(false);
  /** El servidor ha dicho que la guardada ya no es `from`; la que es puede no haber llegado aún. */
  const [stale, setStale] = useState(false);
  if (stale && value !== from) {
    setStale(false);
    setChanged(true);
    setFrom(value);
  }
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editing = draft !== null && enabled;
  const dirty = editing && draft !== from;

  // Escape no tira lo escrito ni cierra el panel: para eso está «Cancelar».
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = section.current;
    if (element === null || !editing) return;
    const keep = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.preventDefault();
    };
    element.addEventListener("keydown", keep);
    return () => element.removeEventListener("keydown", keep);
  }, [editing]);
  const was = useRef(false);
  useEffect(() => {
    if (editing && !was.current) area.current?.focus();
    if (!editing && was.current) editButton.current?.focus();
    was.current = editing;
  }, [editing]);
  useUnsaved(dirty);

  function close() {
    setDraft(null);
    setPreview(false);
    setError(null);
    setChanged(false);
    setStale(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || draft === null) return;
    // Sin tocarla no se guarda, aunque otra persona la haya cambiado entretanto.
    if (draft === from) {
      close();
      return;
    }
    setBusy(true);
    setError(null);
    const reason = await onSave(draft, from);
    setBusy(false);
    if (reason === null) {
      close();
      return;
    }
    if (reason === "description_changed") setStale(true);
    setError(problemText(reason, t("descriptionInvalid")));
  }

  return (
    <section ref={section} aria-label={t("description")} className="flex flex-col gap-2">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <SectionHeading>{t("description")}</SectionHeading>
        {enabled && !editing ? (
          <button
            ref={editButton}
            type="button"
            aria-label={t("editDescription")}
            onClick={() => {
              setFrom(value);
              setDraft(value);
            }}
            className="text-link hover:bg-muted min-h-11 rounded-control px-2 text-sm font-semibold"
          >
            {t("edit")}
          </button>
        ) : null}
      </div>
      {editing ? (
        <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-2">
          <label htmlFor={id} className="text-muted-foreground text-sm">
            {t("descriptionHint")}
          </label>
          <textarea
            ref={area}
            id={id}
            rows={10}
            dir="auto"
            hidden={preview}
            value={draft}
            readOnly={busy}
            onChange={(event) => {
              setDraft(event.target.value);
              setError(null);
            }}
            className="border-input bg-card min-h-48 rounded-control border p-3 font-mono"
          />
          {preview ? (
            <div className="border-border min-h-48 rounded-control border p-3">
              {draft.trim() === "" ? (
                <p className="text-muted-foreground">{t("noDescription")}</p>
              ) : (
                <Markdown source={draft} labels={labels} />
              )}
            </div>
          ) : null}
          {error === null ? null : <FormMessage kind="error">{error}</FormMessage>}
          {changed ? (
            <section
              aria-label={t("descriptionCurrent")}
              className="border-border flex flex-col gap-2 rounded-control border p-3"
            >
              <p className="text-muted-foreground text-sm">{t("descriptionCurrent")}</p>
              {from.trim() === "" ? (
                <p className="text-muted-foreground">{t("noDescription")}</p>
              ) : (
                <Markdown source={from} labels={labels} />
              )}
            </section>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" aria-disabled={busy}>
              {busy ? t("saving") : t(changed ? "replaceDescription" : "save")}
            </Button>
            <Button
              variant="secondary"
              aria-pressed={preview}
              onClick={() => setPreview((current) => !current)}
            >
              {t("preview")}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                // Al terminar de guardar se cierra solo.
                if (!busy) close();
              }}
            >
              {t("cancel")}
            </Button>
          </div>
        </form>
      ) : value.trim() === "" ? (
        <p className="text-muted-foreground">{t("noDescription")}</p>
      ) : (
        <Markdown source={value} labels={labels} />
      )}
    </section>
  );
}
