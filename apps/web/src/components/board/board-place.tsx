"use client";

// Dónde estaba el tablero (vista, filtros y orden) cuando se abrió una tarea en el panel: la URL pasa
// a ser la de la tarea, y al cerrarlo se vuelve a la misma vista. Envuelve el tablero y su panel.
import { usePathname, useSearchParams } from "next/navigation";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { rememberBoard } from "./last-board";

/** El tablero o la lista, el que se vea: recibe el foco si desaparece lo que lo tenía. */
export const VIEW_REGION_ID = "vista-del-tablero";

const Place = createContext<RefObject<string | null> | null>(null);

/** `true` mientras la URL es la de este tablero, no la de una tarea abierta encima. */
export function useOnBoard(): boolean {
  const pathname = usePathname();
  const [home] = useState(pathname);
  return pathname === home;
}

export function BoardPlace({ children }: { children: ReactNode }) {
  const place = useRef<string | null>(null);
  const search = useSearchParams().toString();
  const onBoard = useOnBoard();
  useEffect(() => {
    // Tal como está escrita: `search` solo avisa de que ha cambiado (reescribe las comas).
    if (onBoard && search !== null) {
      place.current = `${window.location.pathname}${window.location.search}`;
      rememberBoard(window.location.pathname);
    }
  }, [onBoard, search]);
  return <Place value={place}>{children}</Place>;
}

/** La última URL del tablero, o `null` si no se conoce. */
export function useBoardPlace(): RefObject<string | null> | null {
  return useContext(Place);
}
