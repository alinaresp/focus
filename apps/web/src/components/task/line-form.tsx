"use client";

// Una línea de texto que se escribe y se guarda: el formulario (`LineForm`), un texto con su botón
// «Editar» (`EditableLine`) y un «+ Añadir» que lo abre (`AddLine`). Si no se guarda, lo escrito
// se queda y se explica por qué. Escape cancela solo el formulario, no el panel que lo contiene.
import { Pencil, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "../ui/button";
import { TextField } from "../ui/text-field";
import { useProblemText } from "./problems";
import { useFormEscape, useUnsaved } from "./unsaved";

export const smallIconButton =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted-foreground " +
  "hover:bg-muted hover:text-foreground";

type SaveText = (text: string) => Promise<string | null>;

export function LineForm({
  label,
  initial = "",
  submitLabel,
  invalid,
  keepOpen = false,
  onSave,
  onClose,
}: {
  label: string;
  initial?: string;
  submitLabel: string;
  invalid: string;
  /** Tras guardar, se vacía y queda listo para la siguiente. */
  keepOpen?: boolean;
  onSave: SaveText;
  onClose: () => void;
}) {
  const t = useTranslations("task");
  const problemText = useProblemText();
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Mientras se guarda no se cierra: al terminar cerraría el que se hubiera vuelto a abrir.
  const cancel = () => {
    if (!busy || keepOpen) onClose();
  };
  useFormEscape(form, cancel);
  useUnsaved(text !== initial);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!keepOpen && text === initial) {
      onClose();
      return;
    }
    setBusy(true);
    setError(null);
    const reason = await onSave(text);
    setBusy(false);
    if (reason !== null) {
      setError(problemText(reason, invalid));
      input.current?.focus();
    }
    // Solo se vacía si nadie ha escrito otra cosa entretanto.
    else if (keepOpen) setText((current) => (current === text ? "" : current));
    else onClose();
  }

  return (
    <form ref={form} method="post" noValidate onSubmit={submit} className="flex flex-col gap-2">
      <TextField
        ref={input}
        id={id}
        label={label}
        autoComplete="off"
        dir="auto"
        value={text}
        // Al guardar se cierra: lo tecleado entretanto se perdería.
        readOnly={busy && !keepOpen}
        onChange={(event) => {
          setText(event.target.value);
          setError(null);
        }}
        error={error ?? undefined}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" aria-disabled={busy}>
          {busy ? t("saving") : submitLabel}
        </Button>
        <Button variant="ghost" onClick={cancel}>
          {t(keepOpen ? "close" : "cancel")}
        </Button>
      </div>
    </form>
  );
}

/** Abre y cierra un formulario; al cerrarlo, el foco vuelve al botón que lo abrió. */
function useOpen() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !open) trigger.current?.focus();
    was.current = open;
  }, [open]);
  return { open, setOpen, trigger };
}

export function EditableLine({
  children,
  value,
  label,
  editLabel,
  invalid,
  enabled,
  onSave,
  actions = null,
}: {
  /** El texto tal como se lee. */
  children: ReactNode;
  value: string;
  label: string;
  /** Nombre accesible del botón. */
  editLabel: string;
  invalid: string;
  enabled: boolean;
  onSave: SaveText;
  actions?: ReactNode;
}) {
  const t = useTranslations("task");
  const { open, setOpen, trigger } = useOpen();
  if (open && enabled) {
    return (
      <LineForm
        label={label}
        initial={value}
        submitLabel={t("save")}
        invalid={invalid}
        onSave={onSave}
        onClose={() => setOpen(false)}
      />
    );
  }
  return (
    <div className="flex items-start gap-1">
      <div className="min-w-0 flex-1">{children}</div>
      {enabled ? (
        <button
          ref={trigger}
          type="button"
          className={smallIconButton}
          aria-label={editLabel}
          onClick={() => setOpen(true)}
        >
          <Pencil aria-hidden="true" className="size-4" />
        </button>
      ) : null}
      {actions}
    </div>
  );
}

export function AddLine({
  trigger: text,
  triggerLabel,
  label,
  invalid,
  keepOpen = false,
  onSave,
}: {
  /** Texto del botón. */
  trigger: string;
  /** Su nombre accesible, si el texto no basta para distinguirlo de otros iguales. */
  triggerLabel?: string;
  label: string;
  invalid: string;
  keepOpen?: boolean;
  onSave: SaveText;
}) {
  const t = useTranslations("task");
  const { open, setOpen, trigger } = useOpen();
  if (open) {
    return (
      <LineForm
        label={label}
        submitLabel={t("create")}
        invalid={invalid}
        keepOpen={keepOpen}
        onSave={onSave}
        onClose={() => setOpen(false)}
      />
    );
  }
  return (
    <button
      ref={trigger}
      type="button"
      aria-label={triggerLabel}
      onClick={() => setOpen(true)}
      className="text-link hover:bg-muted -ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-control px-2 text-sm font-semibold"
    >
      <Plus aria-hidden="true" className="size-4" />
      {text}
    </button>
  );
}
