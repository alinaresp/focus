// Tarjeta de tarea (DESIGN-SYSTEM §6): clave, título (hasta 3 líneas) y metadatos en orden fijo:
// vencimiento, prioridad, checklist, subtareas y asignados. Los huecos de metadatos y avatares
// están siempre reservados, así un cambio en vivo no desplaza nada (CLS < 0,1). El título es texto
// aislado en bidi (adv.unicode.titles) y React lo pinta como texto (xss.title-rendered-as-text).
import type { TaskCard as Card } from "@foco/core";
import { CalendarDays, ListChecks, ListTree } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import { Avatar } from "../settings/avatar";
import { taskPath } from "../shell/paths";
import { formatDay } from "./format";

export interface CardPerson {
  userId: string;
  name: string;
  image: string | null;
}

const DUE_TONE = {
  overdue: "bg-destructive-soft text-on-destructive-soft",
  today: "bg-warning-soft text-on-warning-soft",
  week: "bg-muted text-foreground",
  later: "bg-muted text-foreground",
} as const;

const PRIORITY_BARS = { low: 1, medium: 2, high: 3, urgent: 4 } as const;

function PriorityBars({ filled }: { filled: number }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4" fill="currentColor">
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={1 + i * 4}
          y={12 - i * 3}
          width="2.5"
          height={3 + i * 3}
          rx="0.5"
          opacity={i < filled ? 1 : 0.25}
        />
      ))}
    </svg>
  );
}

const MAX_AVATARS = 3;

/** Id del enlace de la tarjeta: al cerrar el panel de la tarea, el foco vuelve a él. */
export const cardLinkId = (key: string) => `tarea-${key}`;

export function TaskCardView({
  card,
  people,
  dragging = false,
  actions = null,
}: {
  card: Card;
  people: ReadonlyMap<string, CardPerson>;
  /** La tarjeta que se arrastra: borde de 2 px en `primary` y opacidad 0,9 (DESIGN-SYSTEM §4). */
  dragging?: boolean;
  /** El botón `⋯` de la tarjeta, si quien mira puede actuar sobre ella. */
  actions?: ReactNode;
}) {
  const t = useTranslations("board");
  const assignees = card.assigneeIds
    .map((id) => people.get(id))
    .filter((person): person is CardPerson => person !== undefined);
  const shown = assignees.slice(0, MAX_AVATARS);
  const rest = assignees.length - shown.length;
  const priority =
    card.priority in PRIORITY_BARS ? (card.priority as keyof typeof PRIORITY_BARS) : null;
  const due = card.dueDate !== null && card.dueGroup !== "none" ? card.dueGroup : null;

  return (
    <article
      className={`bg-card hover:border-primary relative flex flex-col gap-2 rounded-surface p-3 transition-colors duration-150 ${
        dragging ? "border-primary border-2 opacity-90" : "border-border border"
      }`}
    >
      <div className="-my-2 -mr-2 flex min-h-11 items-center justify-between gap-2">
        <p className="text-muted-foreground font-mono text-xs tabular-nums" data-user-content>
          {card.key}
        </p>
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
      {/* Fila de metadatos siempre presente, con alto reservado para dos líneas: con todos los
          metadatos a la vez caben en dos en una columna de 288 px, y un cambio en vivo no
          desplaza las tarjetas de debajo. */}
      <div className="flex min-h-16 items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap content-start items-center gap-2 text-xs">
          {due === null ? null : (
            <span
              className={`inline-flex items-center gap-1 rounded-control px-2 py-1 ${DUE_TONE[due]}`}
            >
              <CalendarDays aria-hidden="true" className="size-4" />
              {due === "overdue"
                ? t("due.overdue")
                : due === "today"
                  ? t("due.today")
                  : t("due.upcoming")}
              {due === "today" && card.dueTime === null ? null : (
                <span data-user-content>
                  {due === "today" ? card.dueTime : formatDay(card.dueDate!, card.dueTime)}
                </span>
              )}
            </span>
          )}
          {priority === null ? null : (
            <span className="inline-flex items-center gap-1">
              <PriorityBars filled={PRIORITY_BARS[priority]} />
              {t(`priority.${priority}`)}
            </span>
          )}
          {card.checklist.total === 0 ? null : (
            <span className="inline-flex items-center gap-1">
              <ListChecks aria-hidden="true" className="size-4" />
              <span className="sr-only">{t("checklist")}</span>
              <span data-user-content>{`${card.checklist.done}/${card.checklist.total}`}</span>
            </span>
          )}
          {card.subtasks.total === 0 ? null : (
            <span className="inline-flex items-center gap-1">
              <ListTree aria-hidden="true" className="size-4" />
              <span className="sr-only">{t("subtasks")}</span>
              <span data-user-content>{`${card.subtasks.done}/${card.subtasks.total}`}</span>
            </span>
          )}
        </div>
        {/* Hueco de avatares de ancho fijo. */}
        <div className="flex w-20 shrink-0 justify-end">
          {shown.length === 0 ? null : (
            <ul className="flex -space-x-2" aria-label={t("assignees")}>
              {shown.map((person) => (
                <li
                  key={person.userId}
                  className="ring-card rounded-full ring-2"
                  title={person.name}
                  data-user-content
                >
                  <span className="sr-only" data-user-content>
                    {person.name}
                  </span>
                  <Avatar name={person.name} image={person.image} size="small" />
                </li>
              ))}
              {rest > 0 ? (
                <li className="bg-muted text-foreground ring-card flex size-7 items-center justify-center rounded-full text-xs font-bold ring-2">
                  <span className="sr-only">{t("moreAssignees", { count: rest })}</span>
                  <span aria-hidden="true" data-user-content>{`+${rest}`}</span>
                </li>
              ) : null}
            </ul>
          )}
        </div>
      </div>
    </article>
  );
}
