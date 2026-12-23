"use client";

// «Mover a» (FLUJO §8, DESIGN-SYSTEM §6–§7): columnas del tablero y posición (arriba o abajo); al
// cerrarse, el foco vuelve a la tarjeta. «Otro tablero o proyecto…» pasa a transferirla.
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import { Button } from "../ui/button";
import { closeModal } from "../ui/exit";
import { sheetClass, useModal } from "../ui/use-modal";

export interface MoveChoice {
  columnId: string;
  position: "top" | "bottom";
}

export function MoveDialog({
  card,
  columns,
  onMove,
  onTransfer,
  onClose,
}: {
  card: { key: string; columnId: string | null; parentId: string | null };
  columns: readonly { id: string; name: string }[];
  onMove: (choice: MoveChoice) => void;
  /** Pasa a transferir; `null` si quien mira no puede. Una subtarea va siempre con su padre. */
  onTransfer: (() => void) | null;
  onClose: () => void;
}) {
  const t = useTranslations("board");
  const subtask = card.parentId !== null;
  const id = useId();
  // El foco empieza en la columna elegida, no en el primer control.
  const dialog = useModal(onClose, "input[name='columna']:checked");
  const [columnId, setColumnId] = useState(card.columnId ?? columns[0]?.id ?? "");
  const [position, setPosition] = useState<MoveChoice["position"]>(
    // Una subtarea se ordena dentro de su padre: solo cambia de columna.
    subtask ? "bottom" : "top",
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    onMove({ columnId, position });
    closeModal(dialog.current);
  }

  return (
    <dialog ref={dialog} aria-labelledby={`${id}-titulo`} className={sheetClass}>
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
        {subtask || onTransfer === null ? null : (
          <Button variant="ghost" className="self-start" onClick={onTransfer}>
            {t("moveElsewhere")}
          </Button>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit">{t("moveSubmit")}</Button>
          <Button variant="ghost" onClick={() => closeModal(dialog.current)}>
            {t("cancel")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
