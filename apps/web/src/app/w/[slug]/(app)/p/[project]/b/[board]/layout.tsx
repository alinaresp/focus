// El tablero y, encima, el panel de la tarea abierta desde él (`@panel`).
import type { ReactNode } from "react";
import { BoardPlace } from "../../../../../../../../components/board/board-place";

export default function BoardLayout({
  children,
  panel,
}: {
  children: ReactNode;
  panel: ReactNode;
}) {
  return (
    <BoardPlace>
      {children}
      {panel}
    </BoardPlace>
  );
}
