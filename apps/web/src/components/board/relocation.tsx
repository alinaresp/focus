"use client";

// Recolocación animada (DESIGN-SYSTEM §8): cuando las tarjetas cambian de sitio porque otra persona
// movió algo, o porque se deshace un movimiento rechazado, cada una se desliza desde donde estaba, para
// poder seguirla con la vista, y conserva el foco. Los movimientos propios se pintan al instante. Es una clase porque solo
// `getSnapshotBeforeUpdate` ve la pantalla justo antes de que cambie.
import { Component, type ReactNode, type RefObject } from "react";

const DURATION_MS = 200;

type Places = Map<string, { left: number; top: number }>;

interface Before {
  /** `null`: sin animación. */
  places: Places | null;
  /** Id del control de una tarjeta que tenía el foco. */
  focus: string | null;
}

interface Props {
  container: RefObject<HTMLElement | null>;
  /** Cambia cuando cambian las tarjetas o su orden. */
  version: unknown;
  /** El próximo cambio es un movimiento propio: sin animación. Se consume al pintarlo. */
  own: RefObject<boolean>;
  children: ReactNode;
}

const cardsIn = (container: HTMLElement | null) =>
  container === null ? [] : [...container.querySelectorAll<HTMLElement>("[data-task-id]")];

export class Relocation extends Component<Props> {
  override getSnapshotBeforeUpdate(before: Props): Before | null {
    const { container, version, own } = this.props;
    if (before.version === version) return null;
    if (own.current) {
      own.current = false;
      return null;
    }
    const active = document.activeElement;
    const focus = active?.closest("[data-task-id]") && active.id !== "" ? active.id : null;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return { places: null, focus };
    }
    const places: Places = new Map();
    for (const card of cardsIn(container.current)) {
      const { left, top } = card.getBoundingClientRect();
      places.set(card.dataset.taskId!, { left, top });
    }
    return { places, focus };
  }

  override componentDidUpdate(_props: Props, _state: unknown, before: Before | null) {
    if (before === null) return;
    const { places, focus } = before;
    // En otra columna la tarjeta es otro elemento: el foco se habría perdido con el anterior.
    if (focus !== null && document.activeElement === document.body) {
      document.getElementById(focus)?.focus({ preventScroll: true });
    }
    if (places === null) return;
    // Primero se mide todo y después se anima: así el navegador recoloca una sola vez.
    const moves = cardsIn(this.props.container.current).flatMap((card) => {
      const from = places.get(card.dataset.taskId!);
      if (from === undefined) return [];
      const { left, top } = card.getBoundingClientRect();
      const [x, y] = [from.left - left, from.top - top];
      return Math.abs(x) < 1 && Math.abs(y) < 1 ? [] : [{ card, x, y }];
    });
    for (const { card, x, y } of moves) {
      card.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], {
        duration: DURATION_MS,
        easing: "ease-out",
      });
    }
  }

  override render() {
    return this.props.children;
  }
}
