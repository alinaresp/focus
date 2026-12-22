"use client";

// Vista de tablero (FLUJO §7, DESIGN-SYSTEM §5–§6): columnas con icono de categoría, nombre,
// contador y «+ Tarea»; tarjetas en orden de posición. Hace scroll horizontal dentro de su
// contenedor, nunca la página. Owner y admin gestionan columnas desde el menú de su cabecera. Lo que
// se ofrece sale de `allowed`, que decide `core`; cada acción se vuelve a comprobar allí.
import type { TaskList } from "@foco/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Check, Circle, CircleDot, MoreHorizontal, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { apiError } from "../api/errors";
import { useTRPC } from "../api/trpc";
import { useEscape } from "../shell/use-escape";
import { Button } from "../ui/button";
import { TextField } from "../ui/text-field";
import { type CardPerson, TaskCardView } from "./task-card";

type Column = TaskList["columns"][number];
type Category = "not_started" | "active" | "done" | "closed";
const CATEGORIES: readonly Category[] = ["not_started", "active", "done", "closed"];

function CategoryIcon({ category }: { category: string }) {
  switch (category) {
    case "active":
      return <CircleDot aria-hidden="true" className="text-primary size-4 shrink-0" />;
    case "done":
      return <Check aria-hidden="true" className="text-success-text size-4 shrink-0" />;
    case "closed":
      return <Ban aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />;
    default:
      return <Circle aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />;
  }
}

type Editing =
  | { kind: "task"; columnId: string }
  | { kind: "rename"; columnId: string }
  | { kind: "category"; columnId: string }
  | { kind: "delete"; columnId: string }
  | { kind: "new-column" };

const iconButtonClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted-foreground " +
  "hover:bg-muted hover:text-foreground";

export function BoardView({ boardId, initial }: { boardId: string; initial: TaskList }) {
  const t = useTranslations("board");
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const prefix = useId();
  const listOptions = trpc.tasks.list.queryOptions({ boardId });
  const { data } = useQuery({ ...listOptions, initialData: initial });
  // Una carga nueva del servidor (tras archivar o desarchivar desde la barra lateral) manda sobre la
  // caché: `initialData` solo vale para crearla, y los permisos podrían quedarse viejos.
  // También al montar: la caché puede ser de una visita anterior al tablero. `queryKey` es un
  // array nuevo en cada render: el efecto solo actúa ante una carga del servidor que no ha visto.
  const seen = useRef<TaskList | null>(null);
  useEffect(() => {
    if (seen.current === initial) return;
    seen.current = initial;
    queryClient.setQueryData(listOptions.queryKey, initial);
  }, [initial, queryClient, listOptions.queryKey]);
  const board = data ?? initial;
  const { write, manageColumns } = board.allowed;

  const people = useMemo(
    () => new Map<string, CardPerson>(board.people.map((person) => [person.userId, person])),
    [board.people],
  );
  const byColumn = useMemo(() => {
    const map = new Map<string, TaskList["tasks"]>();
    for (const card of board.tasks) {
      if (card.columnId === null) continue;
      map.set(card.columnId, [...(map.get(card.columnId) ?? []), card]);
    }
    return map;
  }, [board.tasks]);

  const [menu, setMenu] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [text, setText] = useState("");
  const [category, setCategory] = useState<Category>("not_started");
  const [target, setTarget] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  /** Id del botón que abrió el editor: al cerrarlo, el foco vuelve allí. */
  const [returnTo, setReturnTo] = useState<string | null>(null);

  // Al abrir un editor, el foco va a su primer control; al cerrarlo, al botón que lo abrió.
  useEffect(() => {
    if (editing !== null) {
      form.current?.querySelector<HTMLElement>("input, select, button")?.focus();
    } else if (returnTo !== null) {
      document.getElementById(returnTo)?.focus();
      setReturnTo(null);
    }
  }, [editing, returnTo]);
  useEscape(
    menu !== null,
    useCallback(() => {
      if (menu !== null) document.getElementById(`${prefix}-menu-${menu}`)?.focus();
      setMenu(null);
    }, [menu, prefix]),
  );

  const mutations = {
    createTask: useMutation(trpc.tasks.create.mutationOptions()),
    createColumn: useMutation(trpc.columns.create.mutationOptions()),
    renameColumn: useMutation(trpc.columns.rename.mutationOptions()),
    moveColumn: useMutation(trpc.columns.move.mutationOptions()),
    setCategory: useMutation(trpc.columns.setCategory.mutationOptions()),
    deleteColumn: useMutation(trpc.columns.delete.mutationOptions()),
  };
  const busy = Object.values(mutations).some((mutation) => mutation.isPending);

  /** Id del botón que abre cada editor. */
  const triggerOf = (next: Editing) =>
    next.kind === "new-column"
      ? `${prefix}-nueva-columna`
      : next.kind === "task"
        ? `${prefix}-nueva-${next.columnId}`
        : `${prefix}-menu-${next.columnId}`;

  function close() {
    if (editing !== null) setReturnTo(triggerOf(editing));
    setEditing(null);
  }

  function start(next: Editing, initialText = "", column?: Column) {
    // Mientras se guarda, no se abre otro editor: su resultado cerraría o vaciaría el nuevo.
    if (busy) return;
    setMenu(null);
    setEditing(next);
    setText(initialText);
    setProblem(null);
    if (column !== undefined) setCategory(column.category as Category);
    if (next.kind === "new-column") setCategory("not_started");
    if (next.kind === "delete") {
      setTarget(board.columns.find((other) => other.id !== next.columnId)?.id ?? "");
    }
  }

  /** `keepOpen`: el texto enviado; el campo se vacía solo si nadie ha escrito otro entretanto. */
  async function run(action: () => Promise<unknown>, keepOpen: string | null = null) {
    setProblem(null);
    try {
      await action();
      if (keepOpen !== null) setText((current) => (current === keepOpen ? "" : current));
      else close();
      await queryClient.invalidateQueries({ queryKey: listOptions.queryKey });
    } catch (error) {
      const reason = apiError(error).reason;
      setProblem(
        reason === "task_invalid"
          ? "titleInvalid"
          : reason === "name_invalid"
            ? "nameInvalid"
            : reason === "last_column"
              ? "lastColumn"
              : reason === "project_archived"
                ? "archived"
                : "failed",
      );
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (editing === null) return;
    switch (editing.kind) {
      case "task":
        // Enter crea y el campo queda listo para la siguiente.
        void run(
          () =>
            mutations.createTask.mutateAsync({ boardId, columnId: editing.columnId, title: text }),
          text,
        );
        return;
      case "rename":
        void run(() =>
          mutations.renameColumn.mutateAsync({ columnId: editing.columnId, name: text }),
        );
        return;
      case "category":
        void run(() => mutations.setCategory.mutateAsync({ columnId: editing.columnId, category }));
        return;
      case "delete":
        void run(() =>
          mutations.deleteColumn.mutateAsync({
            columnId: editing.columnId,
            targetColumnId: target === "" ? null : target,
          }),
        );
        return;
      case "new-column":
        void run(() => mutations.createColumn.mutateAsync({ boardId, name: text, category }));
        return;
    }
  }

  function move(column: Column, direction: -1 | 1) {
    const index = board.columns.findIndex((c) => c.id === column.id);
    // Tras la columna anterior a su nuevo sitio; `null`, la primera.
    const after =
      direction === -1
        ? index >= 2
          ? board.columns[index - 2]!.id
          : null
        : (board.columns[index + 1]?.id ?? null);
    if (direction === 1 && after === null) return;
    setMenu(null);
    // El elemento del menú desaparece: el foco vuelve al botón de acciones de la columna.
    document.getElementById(`${prefix}-menu-${column.id}`)?.focus();
    void run(() => mutations.moveColumn.mutateAsync({ columnId: column.id, afterColumnId: after }));
  }

  const errorText = problem === null ? null : t(problem as "failed");
  const actions = (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={busy}>
        {busy
          ? t("working")
          : editing?.kind === "task" || editing?.kind === "new-column"
            ? t("create")
            : t("save")}
      </Button>
      <Button variant="ghost" onClick={close}>
        {t("cancel")}
      </Button>
    </div>
  );

  function editor(columnId: string | null) {
    if (editing === null) return null;
    // Si los permisos cambian (proyecto archivado) con un editor abierto, este desaparece.
    if (editing.kind === "task" ? !write : !manageColumns) return null;
    const here =
      editing.kind === "new-column"
        ? columnId === null
        : "columnId" in editing && editing.columnId === columnId;
    if (!here) return null;
    const id = `${prefix}-${editing.kind}-${columnId ?? "nueva"}`;
    const escape = (event: React.KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const column = board.columns.find((c) => c.id === columnId);
    return (
      <form
        ref={form}
        method="post"
        noValidate
        onSubmit={submit}
        className="bg-card flex flex-col gap-2 rounded-surface border border-border p-3"
      >
        {editing.kind === "task" || editing.kind === "rename" || editing.kind === "new-column" ? (
          <TextField
            id={id}
            label={editing.kind === "task" ? t("taskTitle") : t("columnName")}
            autoComplete="off"
            value={text}
            onKeyDown={escape}
            onChange={(event) => {
              setText(event.target.value);
              setProblem(null);
            }}
            error={problem === "titleInvalid" || problem === "nameInvalid" ? errorText : undefined}
          />
        ) : null}
        {editing.kind === "category" || editing.kind === "new-column" ? (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-categoria`} className="text-sm font-semibold">
              {t("columnCategory")}
            </label>
            <select
              id={`${id}-categoria`}
              value={category}
              onChange={(event) => setCategory(event.target.value as Category)}
              onKeyDown={escape}
              className="border-input bg-card min-h-12 rounded-control border px-3"
            >
              {CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {t(`category.${value}`)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {editing.kind === "delete" && column !== undefined ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm">{t("deleteColumnIntro", { column: column.name })}</p>
            {board.columns.length > 1 ? (
              <div className="flex flex-col gap-1">
                <label htmlFor={`${id}-destino`} className="text-sm font-semibold">
                  {t("deleteColumnTarget")}
                </label>
                <select
                  id={`${id}-destino`}
                  value={target}
                  onChange={(event) => setTarget(event.target.value)}
                  onKeyDown={escape}
                  className="border-input bg-card min-h-12 rounded-control border px-3"
                >
                  {board.columns
                    .filter((other) => other.id !== column.id)
                    .map((other) => (
                      <option key={other.id} value={other.id} data-user-content>
                        {other.name}
                      </option>
                    ))}
                </select>
              </div>
            ) : null}
          </div>
        ) : null}
        {errorText !== null && problem !== "titleInvalid" && problem !== "nameInvalid" ? (
          <FormMessage kind="error">{errorText}</FormMessage>
        ) : null}
        {editing.kind === "delete" ? (
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" disabled={busy}>
              {busy ? t("working") : t("deleteColumn")}
            </Button>
            <Button variant="ghost" onClick={close}>
              {t("cancel")}
            </Button>
          </div>
        ) : (
          actions
        )}
      </form>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {board.board.archived ? <p className="text-muted-foreground">{t("archived")}</p> : null}
      {board.truncated ? <FormMessage kind="info">{t("truncated")}</FormMessage> : null}
      {/* Un fallo sin editor abierto (reordenar columnas) se explica aquí. */}
      {editing === null && errorText !== null ? (
        <FormMessage kind="error">{errorText}</FormMessage>
      ) : null}
      {/* La región desplazable recibe el foco para poder moverla con el teclado aunque no tenga
          controles (un guest con view): WCAG 2.1.1 y la regla scrollable-region-focusable de axe. */}
      <section
        aria-label={t("columns")}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- región desplazable
        tabIndex={0}
        className="flex min-h-0 flex-1 items-start gap-4 overflow-x-auto overscroll-x-contain pb-4"
      >
        {board.columns.map((column, index) => {
          const cards = byColumn.get(column.id) ?? [];
          const menuOpen = manageColumns && menu === column.id;
          return (
            <section
              key={column.id}
              aria-label={t("columnRegion", { column: column.name })}
              className="bg-background flex w-72 shrink-0 flex-col gap-2"
            >
              <header className="flex items-center gap-1">
                <h2 className="flex min-w-0 flex-1 items-center gap-2 font-semibold">
                  <CategoryIcon category={column.category} />
                  <span className="sr-only">{t(`category.${column.category as Category}`)}</span>
                  <span className="truncate" dir="auto" data-user-content>
                    {column.name}
                  </span>
                  {/* Con el tablero recortado, el número de una columna no se sabe. */}
                  {board.truncated ? null : (
                    <span className="text-muted-foreground text-sm font-normal">
                      <span aria-hidden="true" data-user-content>
                        {cards.length}
                      </span>
                      <span className="sr-only">{t("tasksInColumn", { count: cards.length })}</span>
                    </span>
                  )}
                </h2>
                {write ? (
                  <button
                    id={`${prefix}-nueva-${column.id}`}
                    type="button"
                    className={iconButtonClass}
                    aria-label={t("newTaskIn", { column: column.name })}
                    title={t("newTaskIn", { column: column.name })}
                    onClick={() => start({ kind: "task", columnId: column.id })}
                  >
                    <Plus aria-hidden="true" className="size-5" />
                  </button>
                ) : null}
                {manageColumns ? (
                  <button
                    id={`${prefix}-menu-${column.id}`}
                    type="button"
                    className={iconButtonClass}
                    aria-label={t("columnActions", { column: column.name })}
                    aria-expanded={menuOpen}
                    aria-controls={`${prefix}-acciones-${column.id}`}
                    onClick={() => setMenu(menuOpen ? null : column.id)}
                  >
                    <MoreHorizontal aria-hidden="true" className="size-5" />
                  </button>
                ) : null}
              </header>
              {menuOpen ? (
                <ul
                  id={`${prefix}-acciones-${column.id}`}
                  className="bg-card flex flex-col rounded-control border border-border p-1"
                >
                  {[
                    {
                      label: t("renameColumn"),
                      act: () => start({ kind: "rename", columnId: column.id }, column.name),
                    },
                    {
                      label: t("columnCategory"),
                      act: () => start({ kind: "category", columnId: column.id }, "", column),
                    },
                    ...(index > 0 ? [{ label: t("moveLeft"), act: () => move(column, -1) }] : []),
                    ...(index < board.columns.length - 1
                      ? [{ label: t("moveRight"), act: () => move(column, 1) }]
                      : []),
                    ...(board.columns.length > 1
                      ? [
                          {
                            label: t("deleteColumn"),
                            act: () => start({ kind: "delete", columnId: column.id }),
                          },
                        ]
                      : []),
                  ].map((item) => (
                    <li key={item.label}>
                      <button
                        type="button"
                        onClick={item.act}
                        className="flex min-h-11 w-full items-center rounded-control px-2 text-left text-sm hover:bg-muted"
                      >
                        {item.label}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {editor(column.id)}
              {board.truncated ? (
                <p className="text-muted-foreground px-1 text-sm">{t("columnPartial")}</p>
              ) : null}
              {cards.length === 0 ? (
                board.truncated ? null : (
                  <p className="text-muted-foreground px-1 text-sm">{t("emptyColumn")}</p>
                )
              ) : (
                <ul className="flex flex-col gap-2">
                  {cards.map((card) => (
                    <li key={card.id}>
                      <TaskCardView card={card} people={people} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
        {manageColumns ? (
          <div className="flex w-72 shrink-0 flex-col gap-2">
            {editing?.kind === "new-column" ? (
              editor(null)
            ) : (
              <Button
                id={`${prefix}-nueva-columna`}
                variant="secondary"
                onClick={() => start({ kind: "new-column" })}
              >
                <Plus aria-hidden="true" className="size-5" />
                {t("newColumn")}
              </Button>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
