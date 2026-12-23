// <dialog> nativo en modo modal: atrapa el foco y se cierra con Esc. En móvil es una hoja inferior;
// en escritorio, un diálogo centrado (DESIGN-SYSTEM §6). Quien lo abre recupera el foco en `onClose`.
import { type RefObject, useEffect, useRef } from "react";

export const sheetClass =
  "bg-card text-foreground border-border backdrop:bg-overlay mx-0 mt-auto mb-0 w-full max-w-none " +
  "rounded-t-sheet border p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] " +
  "md:m-auto md:max-w-[520px] md:rounded-surface " +
  // El asa de la hoja, solo en móvil.
  "before:mx-auto before:-mt-3 before:mb-4 before:block before:h-1 before:w-10 before:rounded-full " +
  "before:bg-input md:before:hidden";

export function useModal(
  onClose: () => void,
  /** Control que recibe el foco al abrir; si no, el primero. */
  focus?: string,
): RefObject<HTMLDialogElement | null> {
  const dialog = useRef<HTMLDialogElement>(null);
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
    return () => {
      element.removeEventListener("close", closed);
      if (element.open) element.close();
    };
  }, [focus, onClose]);
  return dialog;
}
