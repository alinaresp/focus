"use client";

// Arrastre de tarjetas (DESIGN-SYSTEM §7, D13): arrastre nativo con pragmatic-drag-and-drop. Cada
// tablero montado tiene su propia instancia; un destino solo acepta tarjetas de la suya, y lo
// externo (archivos, texto, otra pestaña) no es un elemento arrastrable de esta página, así que
// ningún destino lo ve (dnd.drop-from-foreign-source-ignored). Los datos del arrastre solo dicen
// qué tarjeta y dónde: el servidor vuelve a resolver y autorizar cada id (dnd.drag-data-not-trusted).
import {
  draggable,
  dropTargetForElements,
} from "@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { autoScrollForElements } from "@atlaskit/pragmatic-drag-and-drop-auto-scroll/element";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";

export type Edge = "top" | "bottom";

const CARD = "foco-card";
const CARD_TARGET = "foco-card-target";
const COLUMN_TARGET = "foco-column-target";

export interface CardDrag {
  kind: typeof CARD;
  board: symbol;
  taskId: string;
}

export function isCardDrag(data: Record<string | symbol, unknown>, board: symbol): boolean {
  return data.kind === CARD && data.board === board && typeof data.taskId === "string";
}

/** Dónde se soltó, según los destinos bajo el puntero (del más interno al más externo). */
export function dropPlace(
  targets: readonly { data: Record<string | symbol, unknown> }[],
): { columnId: string; card: { taskId: string; edge: Edge } | null } | null {
  const column = targets.find((target) => target.data.kind === COLUMN_TARGET);
  if (column === undefined || typeof column.data.columnId !== "string") return null;
  const card = targets.find((target) => target.data.kind === CARD_TARGET);
  return {
    columnId: column.data.columnId,
    card:
      card !== undefined && typeof card.data.taskId === "string"
        ? { taskId: card.data.taskId, edge: card.data.edge === "top" ? "top" : "bottom" }
        : null,
  };
}

/** Una tarjeta del tablero: se arrastra si `enabled`, y es destino de otras de su tablero. */
export function CardSlot({
  board,
  taskId,
  enabled,
  children,
}: {
  board: symbol;
  taskId: string;
  enabled: boolean;
  children: (state: { dragging: boolean }) => ReactNode;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const [dragging, setDragging] = useState(false);
  const [edge, setEdge] = useState<Edge | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (element === null || !enabled) return;
    return combine(
      draggable({
        element,
        getInitialData: (): Record<string, unknown> & CardDrag => ({ kind: CARD, board, taskId }),
        onDragStart: () => setDragging(true),
        onDrop: () => setDragging(false),
      }),
      dropTargetForElements({
        element,
        // También la propia: soltarla sobre sí misma es dejarla donde estaba, no llevarla al final.
        canDrop: ({ source }) => isCardDrag(source.data, board),
        getData: ({ input }) => {
          const rect = element.getBoundingClientRect();
          return {
            kind: CARD_TARGET,
            taskId,
            edge: input.clientY < rect.top + rect.height / 2 ? "top" : "bottom",
          };
        },
        onDrag: ({ self, source }) =>
          setEdge(
            source.data.taskId === taskId ? null : self.data.edge === "top" ? "top" : "bottom",
          ),
        onDragLeave: () => setEdge(null),
        onDrop: () => setEdge(null),
      }),
    );
  }, [board, taskId, enabled]);
  return (
    <li ref={ref} className="relative">
      {edge === null ? null : (
        <span
          aria-hidden="true"
          className={`bg-primary absolute inset-x-0 h-0.5 rounded-full ${
            edge === "top" ? "-top-1.5" : "-bottom-1.5"
          }`}
        />
      )}
      {children({ dragging })}
    </li>
  );
}

/** Una columna como destino: marca el contorno y la cabecera mientras una tarjeta está encima. */
export function ColumnTarget({
  board,
  columnId,
  enabled,
  children,
}: {
  board: symbol;
  columnId: string;
  enabled: boolean;
  children: (state: { ref: RefObject<HTMLElement | null>; over: boolean }) => ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [over, setOver] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (element === null || !enabled) return;
    const target = dropTargetForElements({
      element,
      canDrop: ({ source }) => isCardDrag(source.data, board),
      getData: () => ({ kind: COLUMN_TARGET, columnId }),
      onDragEnter: () => setOver(true),
      onDragLeave: () => setOver(false),
      onDrop: () => setOver(false),
    });
    // En móvil cada columna se desplaza por dentro; en los demás anchos, la página. El ancho puede
    // cambiar con el tablero abierto.
    const mobile = window.matchMedia("(width < 48rem)");
    let stop: (() => void) | null = null;
    const sync = () => {
      stop?.();
      stop = mobile.matches
        ? autoScrollForElements({
            element,
            canScroll: ({ source }) => isCardDrag(source.data, board),
          })
        : null;
    };
    sync();
    mobile.addEventListener("change", sync);
    return () => {
      mobile.removeEventListener("change", sync);
      stop?.();
      target();
    };
  }, [board, columnId, enabled]);
  return children({ ref, over });
}
