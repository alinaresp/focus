"use client";

// El menú `⋯` de la tarea abierta (FLUJO §9): transferir y enviar a la papelera, según `allowed`.
// Copiar la clave o el enlace y cambiar de columna están siempre a la vista, fuera del menú.
import type { TaskDetail } from "@foco/core";
import { MoreHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { cardLinkId } from "../board/task-card";
import { TransferDialog } from "../board/transfer-dialog";
import { useTrash } from "../board/use-trash";
import { focusAfterClose } from "../ui/focus-soon";
import { smallIconButton } from "./line-form";
import { useLeave } from "./unsaved";
import type { Save } from "./use-task";

const itemClass =
  "flex min-h-11 w-full items-center rounded-control px-2 text-left text-sm hover:bg-muted";

export function TaskActions({
  task,
  save,
  onProblem,
  onTrashing,
  onTrashed,
}: {
  task: TaskDetail;
  save: Save;
  onProblem: (reason: string) => void;
  /** Mientras se envía a la papelera, la tarea no se edita: lo escrito se perdería sin avisar. */
  onTrashing: (pending: boolean) => void;
  /** En el panel, cerrarlo: el aviso con «Deshacer» queda sobre el tablero. */
  onTrashed?: (() => void) | undefined;
}) {
  const t = useTranslations("board");
  const id = useId();
  const [open, setOpen] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [moved, setMoved] = useState<{ key: string; board: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const guard = useLeave();
  const { send, trashed, failed } = useTrash();
  // La tarea que se ve ahora: mientras se envía a la papelera, el panel puede haberse cerrado o
  // haber pasado a otra, con algo a medio escribir.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    shown.current = task.taskId;
    return () => {
      shown.current = null;
    };
  }, [task.taskId]);
  const focusButton = useCallback(() => document.getElementById(id)?.focus(), [id]);

  // Escape cierra el menú y no el panel que lo contiene.
  useEffect(() => {
    const element = box.current;
    if (!open || element === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      focusButton();
    };
    element.addEventListener("keydown", onKey);
    return () => element.removeEventListener("keydown", onKey);
  }, [focusButton, open]);

  const closeTransfer = useCallback(() => {
    setTransferring(false);
    focusAfterClose(id);
  }, [id]);

  async function trash() {
    let trashedAt: string | null = null;
    onTrashing(true);
    const reason = await save(async () => {
      ({ trashedAt } = await send({ taskId: task.taskId }));
    });
    onTrashing(false);
    const here = shown.current === task.taskId;
    if (reason !== null) {
      if (here) onProblem(reason);
      else failed({ id: task.taskId, key: task.key }, () => void trash());
      return;
    }
    if (here) onTrashed?.();
    trashed({ id: task.taskId, key: task.key }, trashedAt, cardLinkId(task.key));
  }

  if (!task.allowed.write) return null;
  return (
    <div ref={box} className="flex flex-col">
      <button
        id={id}
        type="button"
        className={`${smallIconButton} self-end`}
        aria-label={t("cardActions", { key: task.key })}
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        onClick={() => setOpen(!open)}
      >
        <MoreHorizontal aria-hidden="true" className="size-5" />
      </button>
      {open ? (
        <ul
          id={`${id}-menu`}
          className="appear bg-card border-border flex flex-col rounded-control border p-1"
        >
          {task.allowed.transfer ? (
            <li>
              <button
                type="button"
                className={itemClass}
                onClick={() => {
                  setOpen(false);
                  setMoved(null);
                  setTransferring(true);
                }}
              >
                {t("transfer")}
              </button>
            </li>
          ) : null}
          <li>
            <button
              type="button"
              className={itemClass}
              onClick={() => {
                setOpen(false);
                focusButton();
                // Lo escrito sin guardar se perdería: se pregunta antes.
                guard(() => void trash());
              }}
            >
              {t("trash")}
            </button>
          </li>
        </ul>
      ) : null}
      {/* Aquí y no en un toast: con el panel abierto, lo de fuera no se lee ni se pulsa. */}
      <output className="text-muted-foreground text-sm">
        {moved === null || moved.key !== task.key ? null : t("transferred", moved)}
      </output>
      {transferring ? (
        <TransferDialog
          task={{ id: task.taskId, key: task.key }}
          save={save}
          onDone={(board) => setMoved({ key: task.key, board })}
          onClose={closeTransfer}
        />
      ) : null}
    </div>
  );
}
