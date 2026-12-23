// Metadatos de una tarea que comparten la tarjeta y la fila de la lista (DESIGN-SYSTEM §6):
// vencimiento, prioridad, contadores y asignados. Nunca solo con color: siempre con texto.
import type { TaskCard } from "@foco/core";
import { CalendarDays, ListChecks, ListTree } from "lucide-react";
import { useTranslations } from "next-intl";
import { PeopleStack, type StackPerson } from "../ui/people-stack";
import { formatDay } from "./format";

export type CardPerson = StackPerson;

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
  return <PeopleStack people={assignees} label={t("assignees")} />;
}
