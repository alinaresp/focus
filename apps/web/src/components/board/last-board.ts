"use client";

// El último tablero abierto de cada workspace (FLUJO §6). Es del dispositivo (localStorage) y solo una
// ruta: quien la usa comprueba que siga entre los tableros que la persona ve.
import { useSyncExternalStore } from "react";

const PREFIX = "foco.ultimo-tablero.";

export function rememberBoard(pathname: string): void {
  const slug = pathname.split("/")[2];
  if (slug === undefined) return;
  try {
    window.localStorage.setItem(PREFIX + slug, pathname);
  } catch {
    // Almacenamiento bloqueado o lleno: se ofrece el primer tablero.
  }
}

const never = () => () => {};

export interface BoardLink {
  path: string;
  name: string;
}

/** El último tablero abierto si aún se ve; si no, el primero, o `null` si no hay ninguno. */
export function useLastBoard(slug: string, boards: readonly BoardLink[]): BoardLink | null {
  const stored = useSyncExternalStore(
    never,
    () => {
      try {
        return window.localStorage.getItem(PREFIX + slug);
      } catch {
        return null;
      }
    },
    () => null,
  );
  return boards.find((board) => board.path === stored) ?? boards[0] ?? null;
}
