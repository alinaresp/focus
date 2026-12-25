"use client";

// Elegir varios de una lista (asignados, tags): un botón que despliega casillas, con un filtro
// cuando son muchas. Cada casilla se guarda al marcarla.
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { TextField } from "../ui/text-field";
import { EditableLine } from "./line-form";

const FILTER_FROM = 8;

export interface PickOption {
  id: string;
  name: string;
  hint?: string;
  /** El nombre sale del catálogo, no de un usuario. */
  fixed?: boolean;
}

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export function CheckPicker({
  trigger,
  legend,
  empty,
  options,
  selected,
  onToggle,
  max = Number.POSITIVE_INFINITY,
  rename,
  children = null,
}: {
  trigger: string;
  legend: string;
  empty: string;
  options: readonly PickOption[];
  selected: ReadonlySet<string>;
  onToggle: (id: string, on: boolean) => void;
  /** Cuántos se pueden elegir a la vez. */
  max?: number;
  /** Si las opciones se pueden renombrar aquí mismo, cada una lleva su botón. */
  rename?: {
    label: string;
    editLabel: (name: string) => string;
    invalid: string;
    onSave: (id: string, name: string) => Promise<string | null>;
  };
  children?: ReactNode;
}) {
  const t = useTranslations("task");
  const id = useId();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const full = selected.size >= max;
  const wanted = plain(filter.trim());
  const fits = (option: Pick<PickOption, "name" | "hint">) =>
    wanted === "" ||
    plain(option.name).includes(wanted) ||
    plain(option.hint ?? "").includes(wanted);
  const shown = options.filter(fits);
  const filterId = `${id}-filtro`;
  /** La que se renombró a algo que no encaja en el filtro: su fila se irá al releer, que puede tardar o
   * fallar la primera vez. */
  const leaving = useRef<string | null>(null);
  useEffect(() => {
    if (leaving.current === null || shown.some((option) => option.id === leaving.current)) return;
    leaving.current = null;
    if (document.activeElement === document.body) document.getElementById(filterId)?.focus();
  });

  async function save(option: PickOption, name: string): Promise<string | null> {
    leaving.current = fits({ ...option, name }) ? null : option.id;
    const problem = (await rename?.onSave(option.id, name)) ?? null;
    if (problem !== null) leaving.current = null;
    return problem;
  }
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="text-link hover:bg-muted -ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-control px-2 text-sm font-semibold"
      >
        {trigger}
        <ChevronDown
          aria-hidden="true"
          className={`size-4 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open ? (
        <div
          id={id}
          className="appear border-border flex flex-col gap-2 rounded-surface border p-3"
        >
          {options.length > FILTER_FROM ? (
            <TextField
              id={filterId}
              label={t("filter")}
              autoComplete="off"
              value={filter}
              onChange={(event) => {
                leaving.current = null;
                setFilter(event.target.value);
              }}
            />
          ) : null}
          {full ? <p className="text-sm">{t("pickLimit", { max })}</p> : null}
          <fieldset className="flex max-h-64 flex-col overflow-y-auto">
            <legend className="sr-only">{legend}</legend>
            {shown.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {options.length === 0 ? empty : t("noMatches")}
              </p>
            ) : null}
            {shown.map((option) => {
              const choice = (
                <label
                  key={option.id}
                  className="hover:bg-muted flex min-h-11 items-center gap-3 rounded-control px-2"
                >
                  <input
                    type="checkbox"
                    className="size-5 shrink-0"
                    checked={selected.has(option.id)}
                    disabled={full && !selected.has(option.id)}
                    onChange={(event) => onToggle(option.id, event.target.checked)}
                  />
                  <span
                    className="min-w-0 wrap-anywhere"
                    dir="auto"
                    data-user-content={option.fixed === true ? undefined : true}
                  >
                    {option.name}
                  </span>
                  {option.hint === undefined ? null : (
                    <span className="text-muted-foreground truncate text-sm" data-user-content>
                      {option.hint}
                    </span>
                  )}
                </label>
              );
              return rename === undefined ? (
                choice
              ) : (
                <EditableLine
                  key={option.id}
                  value={option.name}
                  label={rename.label}
                  editLabel={rename.editLabel(option.name)}
                  invalid={rename.invalid}
                  enabled
                  onSave={(name) => save(option, name)}
                >
                  {choice}
                </EditableLine>
              );
            })}
          </fieldset>
          {children}
        </div>
      ) : null}
    </div>
  );
}
