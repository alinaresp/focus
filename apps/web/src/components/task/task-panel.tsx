"use client";

// La tarea como panel lateral sobre su tablero (FLUJO §9, DESIGN-SYSTEM §5): 420 px desde tablet,
// 560 px en escritorio amplio y a pantalla completa en móvil. Es un <dialog> modal: atrapa el foco,
// se cierra con Escape y, al cerrarse, el foco vuelve a la tarjeta. Cerrar sustituye la entrada del
// historial, y pasar a otra tarea dentro del panel también: «Atrás» desde el tablero no lo reabre.
import type { TaskDetail } from "@foco/core";
import { taskChannel } from "@foco/core/realtime-protocol";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useBoardPlace, VIEW_REGION_ID } from "../board/board-place";
import { prepareExit } from "../ui/exit";
import { cardLinkId } from "../board/task-card";
import { ConnectionChip } from "../realtime/connection-chip";
import { Presence } from "../realtime/presence";
import { smallIconButton } from "./line-form";
import { TaskView } from "./task-view";
import { UnsavedProvider, useLeave } from "./unsaved";

interface PanelProps {
  task: TaskDetail;
  boardHref: string;
}

export function TaskPanel(props: PanelProps) {
  return (
    <UnsavedProvider>
      <PanelDialog {...props} />
    </UnsavedProvider>
  );
}

/** El panel que se está quitando en este mismo cambio de pantalla. */
let replaced: HTMLDialogElement | null = null;

function PanelDialog({ task, boardHref }: PanelProps) {
  const t = useTranslations("task");
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const guard = useLeave();
  // A la vista del tablero de la que se vino, con sus filtros.
  const place = useBoardPlace();
  const leave = useCallback(
    () => router.replace(place?.current ?? boardHref, { scroll: false }),
    [boardHref, place, router],
  );
  const askToLeave = useCallback(() => guard(leave), [guard, leave]);

  // `useLayoutEffect`: al desmontar se cierra con el diálogo aún en la página, y el navegador
  // devuelve el foco a lo que lo tenía. Si ya no está (se llegó desde otra tarea), va a la tarjeta.
  const parentKey = task.parent === null || task.parent === "hidden" ? null : task.parent.key;
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    // De una tarea a otra el panel ya estaba: ni sale ni entra.
    if (replaced !== null && replaced !== element) element.dataset["still"] = "";
    element.showModal();
    return () => {
      const show = prepareExit(element);
      replaced = element;
      queueMicrotask(() => {
        replaced = null;
        if (!element.isConnected && document.querySelector("dialog[data-panel][open]") === null) {
          show();
        }
      });
      element.close();
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active !== null && active !== document.body) return;
        const card =
          document.getElementById(cardLinkId(task.key)) ??
          (parentKey === null ? null : document.getElementById(cardLinkId(parentKey))) ??
          // Se fue a la papelera, o a otro tablero: el tablero o la lista.
          document.getElementById(VIEW_REGION_ID);
        card?.focus();
      });
    };
  }, [task.key, parentKey]);
  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    const cancelled = (event: Event) => {
      event.preventDefault();
      askToLeave();
    };
    // El navegador puede cerrarlo sin permitir evitarlo (Escape dos veces): la ruta lo sigue.
    const closed = () => {
      if (element.isConnected && !element.open) leave();
    };
    element.addEventListener("cancel", cancelled);
    element.addEventListener("close", closed);
    return () => {
      element.removeEventListener("cancel", cancelled);
      element.removeEventListener("close", closed);
    };
  }, [askToLeave, leave]);

  return (
    <dialog
      ref={dialog}
      data-panel=""
      aria-label={t("panel", { key: task.key })}
      className="bg-card text-foreground border-border backdrop:bg-overlay m-0 ml-auto h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain p-4 max-md:pl-[max(1rem,env(safe-area-inset-left))] pt-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] md:w-[420px] md:border-l min-[1440px]:w-[560px]"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className={smallIconButton}
          aria-label={t("backToBoard")}
          onClick={askToLeave}
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
        </button>
        <div className="flex items-center gap-2">
          <ConnectionChip />
          <Presence channel={taskChannel(task.taskId)} />
        </div>
      </div>
      <TaskView initial={task} heading="h2" onTrashed={leave} />
    </dialog>
  );
}
