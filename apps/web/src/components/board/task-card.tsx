"use client";

// Tarjeta de tarea (DESIGN-SYSTEM §6): clave, título (hasta 3 líneas) y metadatos en orden fijo:
// vencimiento, prioridad, checklist, subtareas y asignados. Los huecos de metadatos y avatares
// están siempre reservados, así un cambio en vivo no desplaza nada (CLS < 0,1). El título es texto
// aislado en bidi (adv.unicode.titles) y React lo pinta como texto (xss.title-rendered-as-text).
import type { TaskCard as Card } from "@foco/core";
import { useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import { FocusChip, useFocusOn } from "../focus/focus-chip";
import { taskPath } from "../shell/paths";
import { Assignees, type CardPerson, DueChip, PriorityLabel, Progress } from "./task-meta";

/** Id del enlace de la tarjeta: al cerrar el panel de la tarea, el foco vuelve a él. */
export const cardLinkId = (key: string) => `tarea-${key}`;

export function TaskCardView({
  card,
  people,
  dragging = false,
  draggable = false,
  actions = null,
  parentTitle = null,
}: {
  card: Card;
  people: ReadonlyMap<string, CardPerson>;
  /** La tarjeta que se arrastra: borde de 2 px en `primary` y opacidad 0,9 (DESIGN-SYSTEM §4). */
  dragging?: boolean;
  /** Con el dedo, la pulsación larga la arrastra: ni selecciona el texto ni abre el menú del enlace. */
  draggable?: boolean;
  /** El botón `⋯` de la tarjeta, si quien mira puede actuar sobre ella. */
  actions?: ReactNode;
  /** Fuera de su tablero, el padre de una subtarea va debajo del título. */
  parentTitle?: string | null;
}) {
  const t = useTranslations("board");
  const focus = useFocusOn(card.id);
  return (
    <article
      className={`bg-card hover:border-primary relative flex flex-col gap-2 rounded-surface p-3 ${
        dragging ? "border-primary border-2 opacity-90" : "border-border border"
      } ${focus === null ? "" : "border-l-focus border-l-[3px]"} ${draggable ? "pointer-coarse:select-none [-webkit-touch-callout:none]" : ""}`}
    >
      <div className="-my-2 -mr-2 flex min-h-11 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <p className="text-muted-foreground font-mono text-xs tabular-nums" data-user-content>
            {card.key}
          </p>
          {/* Junto a la clave, en una fila de alto fijo: al empezar o terminar no desplaza nada. */}
          {focus === null ? null : <FocusChip state={focus} />}
        </div>
        {/* Por encima del enlace, que ocupa toda la tarjeta. */}
        {actions === null ? null : <div className="relative z-10">{actions}</div>}
      </div>
      <h3
        dir="auto"
        className="line-clamp-3 font-semibold wrap-anywhere [unicode-bidi:isolate]"
        data-user-content
      >
        {/* Toda la tarjeta abre la tarea. No se arrastra como enlace: se arrastra la tarjeta. Sin
            precarga: serían tantas lecturas como tarjetas a la vista. */}
        <Link
          id={cardLinkId(card.key)}
          href={taskPath(card.key)}
          prefetch={false}
          scroll={false}
          draggable={false}
          className="after:absolute after:inset-0"
        >
          {card.title}
        </Link>
      </h3>
      {parentTitle === null ? null : (
        <p className="text-muted-foreground flex min-w-0 gap-1 text-sm">
          <span className="shrink-0">{t("subtaskOf")}</span>
          <span className="truncate [unicode-bidi:isolate]" dir="auto" data-user-content>
            {parentTitle}
          </span>
        </p>
      )}
      {/* Fila de metadatos siempre presente, con alto reservado para dos líneas: con todos los
          metadatos a la vez caben en dos en una columna de 288 px, y un cambio en vivo no
          desplaza las tarjetas de debajo. */}
      <div className="flex min-h-16 items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap content-start items-center gap-2 text-xs">
          <DueChip card={card} />
          <PriorityLabel priority={card.priority} />
          <Progress card={card} />
        </div>
        {/* Hueco de avatares de ancho fijo. */}
        <div className="flex w-20 shrink-0 justify-end">
          <Assignees ids={card.assigneeIds} people={people} />
        </div>
      </div>
    </article>
  );
}
