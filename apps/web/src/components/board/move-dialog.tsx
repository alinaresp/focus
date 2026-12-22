"use client";

// «Mover a» (FLUJO §8, DESIGN-SYSTEM §6–§7): columnas del tablero y posición (arriba o abajo). Es
// un <dialog> nativo en modo modal: atrapa el foco y se cierra con Esc; al cerrarse, el foco vuelve
// a la tarjeta. En móvil es una hoja inferior; en escritorio, un diálogo centrado. «Otro tablero o
// proyecto…» llega con la transferencia (F1-T18).
import type { TaskList } from "@foco/core";
import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "../ui/button";

export interface MoveChoice {
  columnId: string;
  position: "top" | "bottom";
}

export function MoveDialog({
  card,
  columns,
  onMove,
  onClose,
}: {
  card: { key: string; columnId: string | null; parentId: string | null };
  columns: TaskList["columns"];
  onMove: (choice: MoveChoice) => void;
  onClose: () => void;
}) {
  const t = useTranslations("board");
  const subtask = card.parentId !== null;
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [columnId, setColumnId] = useState(card.columnId ?? columns[0]?.id ?? "");
  const [position, setPosition] = useState<MoveChoice["position"]>(
    // Una subtarea se ordena dentro de su padre: solo cambia de columna.
    subtask ? "bottom" : "top",
  );

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    element.showModal();
    // El foco empieza en la columna elegida, no en el primer control.
    element.querySelector<HTMLInputElement>("input[name='columna']:checked")?.focus();
    // Un `close` encolado que llega con el diálogo abierto es de un cierre anterior: Strict Mode
    // monta, desmonta y vuelve a montar.
    const closed = () => {
      if (!element.open) onClose();
    };
    element.addEventListener("close", closed);
    return () => {
      element.removeEventListener("close", closed);
      if (element.open) element.close();
    };
  }, [onClose]);

  function submit(event: FormEvent) {
    event.preventDefault();
    onMove({ columnId, position });
    dialog.current?.close();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-titulo`}
      className="bg-card text-foreground border-border backdrop:bg-overlay mx-0 mt-auto mb-0 w-full max-w-none rounded-t-2xl border p-6 md:m-auto md:max-w-[520px] md:rounded-surface"
    >
      <form method="dialog" onSubmit={submit} className="flex flex-col gap-4">
        <h2 id={`${id}-titulo`} className="text-lg font-semibold">
          {t("moveTitle", { key: card.key })}
        </h2>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-semibold">{t("moveColumn")}</legend>
          {columns.map((column) => (
            <label
              key={column.id}
              className="hover:bg-muted flex min-h-11 items-center gap-3 rounded-control px-2"
            >
              <input
                type="radio"
                name="columna"
                value={column.id}
                checked={columnId === column.id}
                onChange={() => setColumnId(column.id)}
                className="size-5"
              />
              <span className="min-w-0 flex-1 truncate" dir="auto" data-user-content>
                {column.name}
              </span>
              {column.id === card.columnId ? (
                <span className="text-muted-foreground text-sm">{t("moveCurrent")}</span>
              ) : null}
            </label>
          ))}
        </fieldset>
        {subtask ? null : (
          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <legend className="mb-1 text-sm font-semibold">{t("movePosition")}</legend>
            {(["top", "bottom"] as const).map((value) => (
              <label key={value} className="flex min-h-11 items-center gap-2">
                <input
                  type="radio"
                  name="posicion"
                  value={value}
                  checked={position === value}
                  onChange={() => setPosition(value)}
                  className="size-5"
                />
                {t(value === "top" ? "moveTop" : "moveBottom")}
              </label>
            ))}
          </fieldset>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit">{t("moveSubmit")}</Button>
          <Button variant="ghost" onClick={() => dialog.current?.close()}>
            {t("cancel")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
