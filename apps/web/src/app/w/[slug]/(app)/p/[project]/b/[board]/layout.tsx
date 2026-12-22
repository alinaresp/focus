// El tablero y, encima, el panel de la tarea abierta desde él (`@panel`).
import type { ReactNode } from "react";

export default function BoardLayout({
  children,
  panel,
}: {
  children: ReactNode;
  panel: ReactNode;
}) {
  return (
    <>
      {children}
      {panel}
    </>
  );
}
