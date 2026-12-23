// <dialog> nativo en modo modal: atrapa el foco y se cierra con Esc. En móvil es una hoja inferior;
// en escritorio, un diálogo centrado (DESIGN-SYSTEM §6). Quien lo abre recupera el foco en `onClose`.
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { prepareExit } from "./exit";

export const sheetClass =
  "bg-card text-foreground border-border backdrop:bg-overlay mx-0 mt-auto mb-0 w-full max-w-none " +
  "rounded-t-sheet border p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] " +
  "md:m-auto md:max-w-[520px] md:rounded-surface " +
  // El asa de la hoja, solo en móvil.
  "before:mx-auto before:-mt-3 before:mb-4 before:block before:h-1 before:w-10 before:rounded-full " +
  "before:bg-input md:before:hidden";

/** Quien lo abrió lo quita de la página sin cerrarlo antes: también sale. */
export function useExitOnUnmount(dialog: RefObject<HTMLDialogElement | null>): void {
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    return () => {
      if (!element.open) return;
      const show = prepareExit(element);
      // Strict Mode desmonta y vuelve a montar con el diálogo en su sitio: eso no es salir.
      queueMicrotask(() => {
        if (element.isConnected) return;
        // Si da paso a otro diálogo («Mover a» a «Transferir»), la copia lo taparía.
        if (document.querySelector("dialog[open]:not([data-panel])") === null) show();
      });
    };
  }, [dialog]);
}

/** Con Escape lo cierra el navegador: la salida se prepara cuando avisa y se ve si de verdad cierra. */
export function exitOnCancel(element: HTMLDialogElement): () => void {
  const cancelled = () => {
    const show = prepareExit(element);
    element.addEventListener("close", show, { once: true });
    setTimeout(() => {
      if (element.open) element.removeEventListener("close", show);
    });
  };
  element.addEventListener("cancel", cancelled);
  return () => element.removeEventListener("cancel", cancelled);
}

export function useModal(
  onClose: () => void,
  /** Control que recibe el foco al abrir; si no, el primero. */
  focus?: string,
): RefObject<HTMLDialogElement | null> {
  const dialog = useRef<HTMLDialogElement>(null);
  useExitOnUnmount(dialog);
  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    element.showModal();
    if (focus !== undefined) element.querySelector<HTMLElement>(focus)?.focus();
    // Un `close` encolado que llega con el diálogo abierto es de un cierre anterior: Strict Mode
    // monta, desmonta y vuelve a montar.
    const closed = () => {
      if (!element.open) onClose();
    };
    element.addEventListener("close", closed);
    const stopWatching = exitOnCancel(element);
    return () => {
      stopWatching();
      element.removeEventListener("close", closed);
      if (element.open) element.close();
    };
  }, [focus, onClose]);
  return dialog;
}
