"use client";

// Filtros y orden de la lista. Cada cambio va a la URL al momento; las casillas marcadas salen de la
// consulta ya comprobada, así que un id que no se ofrece no cuenta ni se conserva.
import type { TaskFilterOptions, TaskListQuery } from "@foco/core";
import { ArrowDownNarrowWide, ArrowUpNarrowWide } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { useHydrated } from "../account/use-hydrated";
import { CheckPicker, type PickOption } from "../task/check-picker";
import { Button } from "../ui/button";
import { type BoardParams, CHOICES, MAX_IDS } from "./params";

/** Añade o quita un valor; una lista vacía sale de la URL. */
function toggled<T>(values: readonly T[] | undefined, value: T, on: boolean): T[] | null {
  const rest = (values ?? []).filter((other) => other !== value);
  const next = on ? [...rest, value] : rest;
  return next.length === 0 ? null : next;
}

export function ListFilters({
  params,
  query,
  options,
  onChange,
}: {
  params: BoardParams;
  query: TaskListQuery;
  options: TaskFilterOptions;
  onChange: (change: Partial<BoardParams>) => void;
}) {
  const t = useTranslations("list");
  const board = useTranslations("board");
  const id = useId();
  const hydrated = useHydrated();
  const label = (name: "assignee" | "tag" | "priority" | "category" | "due", count: number) =>
    count === 0 ? t(`filters.${name}`) : t("filterActive", { name: t(`filters.${name}`), count });

  const priorities: PickOption[] = Object.values(CHOICES.prioridad).map((value) => ({
    id: value,
    name: value === "none" ? t("noPriority") : board(`priority.${value}`),
    fixed: true,
  }));
  const categories: PickOption[] = Object.values(CHOICES.categoria).map((value) => ({
    id: value,
    name: board(`category.${value}`),
    fixed: true,
  }));
  const due: PickOption[] = Object.values(CHOICES.vence).map((value) => ({
    id: value,
    name: t(`dueGroup.${value}`),
    fixed: true,
  }));
  const direction = params.sentido ?? "asc";

  return (
    <div className="flex flex-col gap-2">
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="sr-only">{t("filtersLabel")}</legend>
        <CheckPicker
          trigger={label("assignee", query.assigneeIds?.length ?? 0)}
          legend={t("filters.assignee")}
          empty={t("noPeople")}
          options={options.people.map((person) => ({
            id: person.userId,
            name: person.name,
            hint: `@${person.handle}`,
          }))}
          selected={new Set(query.assigneeIds)}
          max={MAX_IDS}
          onToggle={(value, on) => onChange({ asignado: toggled(query.assigneeIds, value, on) })}
        />
        <CheckPicker
          trigger={label("tag", query.tagIds?.length ?? 0)}
          legend={t("filters.tag")}
          empty={t("noTags")}
          options={options.tags.map((tag) => ({ id: tag.tagId, name: tag.name }))}
          selected={new Set(query.tagIds)}
          max={MAX_IDS}
          onToggle={(value, on) => onChange({ tag: toggled(query.tagIds, value, on) })}
        />
        <CheckPicker
          trigger={label("priority", query.priorities?.length ?? 0)}
          legend={t("filters.priority")}
          empty=""
          options={priorities}
          selected={new Set<string>(query.priorities)}
          onToggle={(value, on) =>
            onChange({
              prioridad: toggled(
                params.prioridad ?? [],
                value as NonNullable<BoardParams["prioridad"]>[number],
                on,
              ),
            })
          }
        />
        <CheckPicker
          trigger={label("category", query.categories?.length ?? 0)}
          legend={t("filters.category")}
          empty=""
          options={categories}
          selected={new Set<string>(query.categories)}
          onToggle={(value, on) =>
            onChange({
              categoria: toggled(
                params.categoria ?? [],
                value as NonNullable<BoardParams["categoria"]>[number],
                on,
              ),
            })
          }
        />
        <CheckPicker
          trigger={label("due", query.due?.length ?? 0)}
          legend={t("filters.due")}
          empty=""
          options={due}
          selected={new Set<string>(query.due)}
          onToggle={(value, on) =>
            onChange({
              vence: toggled(
                params.vence ?? [],
                value as NonNullable<BoardParams["vence"]>[number],
                on,
              ),
            })
          }
        />
      </fieldset>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label htmlFor={`${id}-orden`} className="text-sm font-semibold">
          {t("sortBy")}
        </label>
        <select
          id={`${id}-orden`}
          disabled={!hydrated}
          value={query.sort ?? "position"}
          onChange={(event) =>
            onChange({ orden: event.target.value as NonNullable<BoardParams["orden"]> })
          }
          className="border-input bg-card min-h-12 rounded-control border px-3 md:min-h-11"
        >
          {Object.values(CHOICES.orden).map((value) => (
            <option key={value} value={value}>
              {t(`sort.${value}`)}
            </option>
          ))}
        </select>
        <Button
          variant="ghost"
          onClick={() => onChange({ sentido: direction === "asc" ? "desc" : null })}
        >
          {direction === "asc" ? (
            <ArrowUpNarrowWide aria-hidden="true" className="size-5" />
          ) : (
            <ArrowDownNarrowWide aria-hidden="true" className="size-5" />
          )}
          {t(`direction.${direction}`)}
        </Button>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={query.includeSubtasks === true}
            disabled={!hydrated}
            onChange={(event) => onChange({ subtareas: event.target.checked ? true : null })}
          />
          {t("includeSubtasks")}
        </label>
      </div>
    </div>
  );
}
