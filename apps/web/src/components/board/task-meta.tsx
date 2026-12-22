// Metadatos de una tarea que comparten la tarjeta y la fila de la lista (DESIGN-SYSTEM §6):
// vencimiento, prioridad, contadores y asignados. Nunca solo con color: siempre con texto.
import type { TaskCard } from "@foco/core";
import { CalendarDays, ListChecks, ListTree } from "lucide-react";
import { useTranslations } from "next-intl";
import { Avatar } from "../settings/avatar";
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

export function DueChip({ card }: { card: TaskCard }) {
  const t = useTranslations("board");
  const due = card.dueDate !== null && card.dueGroup !== "none" ? card.dueGroup : null;
  if (due === null) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded-control px-2 py-1 ${DUE_TONE[due]}`}>
      <CalendarDays aria-hidden="true" className="size-4" />
      {due === "overdue" ? t("due.overdue") : due === "today" ? t("due.today") : t("due.upcoming")}
      {due === "today" && card.dueTime === null ? null : (
        <span data-user-content>
          {due === "today" ? card.dueTime : formatDay(card.dueDate!, card.dueTime)}
        </span>
      )}
    </span>
  );
}

export function PriorityLabel({ priority }: { priority: string }) {
  const t = useTranslations("board");
  if (!Object.hasOwn(PRIORITY_BARS, priority)) return null;
  const known = priority as keyof typeof PRIORITY_BARS;
  return (
    <span className="inline-flex items-center gap-1">
      <PriorityBars filled={PRIORITY_BARS[known]} />
      {t(`priority.${known}`)}
    </span>
  );
}

/** Checklist y subtareas, hechos / total; nada si no hay. */
export function Progress({ card }: { card: TaskCard }) {
  const t = useTranslations("board");
  return (
    <>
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
    </>
  );
}

const MAX_AVATARS = 3;

export function Assignees({
  ids,
  people,
}: {
  ids: readonly string[];
  people: ReadonlyMap<string, CardPerson>;
}) {
  const t = useTranslations("board");
  const assignees = ids
    .map((id) => people.get(id))
    .filter((person): person is CardPerson => person !== undefined);
  const shown = assignees.slice(0, MAX_AVATARS);
  const rest = assignees.length - shown.length;
  if (shown.length === 0) return null;
  return (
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
  );
}
