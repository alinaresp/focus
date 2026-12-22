"use client";

// Vista de lista de un tablero (PRD §7.5, FLUJO §7): una tabla virtualizada con las tareas que pasan
// los filtros, en el orden elegido. Filtros y orden viven en la URL (params.ts); filtra y ordena el
// servidor. Se puede mover una tarea de columna sin salir de la lista; el resto se hace en la tarea.
import type { TaskFilterOptions, TaskList, TaskListQuery } from "@foco/core";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { apiError } from "../api/errors";
import { useTRPC } from "../api/trpc";
import { useServerData } from "../api/use-server-data";
import { useOnBoard } from "../board/board-place";
import { type MoveChoice, MoveDialog } from "../board/move-dialog";
import { isTyping, useShortcutPrefs } from "../board/shortcuts";
import { taskPath } from "../shell/paths";
import { Button } from "../ui/button";
import { useToasts } from "../ui/toast";
import { ListFilters } from "./list-filters";
import { ListTable, moveButtonId } from "./list-table";
import { type BoardParams, boardParams, listQuery } from "./params";

interface ListViewProps {
  boardId: string;
  /** Lo que cargó el servidor para `initialQuery`. */
  initial: TaskList;
  initialQuery: TaskListQuery;
  initialOptions: TaskFilterOptions;
}

export function ListView(props: ListViewProps) {
  return (
    <NuqsAdapter>
      <BoardList {...props} />
    </NuqsAdapter>
  );
}

const CLEAR_ID = "quitar-filtros";
const sameQuery = (a: TaskListQuery, b: TaskListQuery) => JSON.stringify(a) === JSON.stringify(b);

function BoardList({ boardId, initial, initialQuery, initialOptions }: ListViewProps) {
  const t = useTranslations("list");
  const board = useTranslations("board");
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { toast, announce } = useToasts();
  // Con una tarea abierta en el panel la URL es la suya: la lista de detrás conserva sus filtros.
  const onBoard = useOnBoard();
  const [current, setParams] = useQueryStates(boardParams);
  const [kept, setKept] = useState<BoardParams>(current);
  if (onBoard && kept !== current) setKept(current);
  const params = onBoard ? current : kept;

  const optionsQuery = trpc.tasks.filters.queryOptions({ boardId });
  const { data: loadedOptions } = useQuery({ ...optionsQuery, initialData: initialOptions });
  useServerData(optionsQuery.queryKey, initialOptions);
  const options = loadedOptions ?? initialOptions;
  const query = useMemo(() => listQuery(params, options), [params, options]);

  // Lo del servidor es de cuando se cargó: al volver mucho después al mismo filtro se relee.
  const [loadedAt] = useState(() => Date.now());
  useServerData(trpc.tasks.list.queryKey({ boardId, query: initialQuery }), initial);
  const { data, error, isPlaceholderData, refetch } = useQuery({
    ...trpc.tasks.list.queryOptions({ boardId, query }),
    ...(sameQuery(query, initialQuery)
      ? { initialData: initial, initialDataUpdatedAt: loadedAt }
      : {}),
    // Mientras llega el filtro nuevo se sigue viendo el anterior.
    placeholderData: keepPreviousData,
  });

  // «Mover a» (FLUJO §8) y los atajos que tienen sentido fuera de su columna (DESIGN-SYSTEM §7).
  const write = data?.allowed.write === true;
  const moveTask = useMutation(trpc.tasks.move.mutationOptions());
  const [moveFor, setMoveFor] = useState<string | null>(null);
  const closeMove = useCallback(() => {
    setMoveFor((taskId) => {
      if (taskId !== null) {
        requestAnimationFrame(() => document.getElementById(moveButtonId(taskId))?.focus());
      }
      return null;
    });
  }, []);
  // Si la tarea movida deja de cumplir los filtros, su fila se va con el foco: pasa a la siguiente
  // fila que quede o, sin filas, a «Quitar filtros».
  const movedRow = useRef<{ taskId: string; next: string[] } | null>(null);
  const tasks = data?.tasks;
  useEffect(() => {
    const moved = movedRow.current;
    if (moved === null || tasks === undefined) return;
    if (tasks.some((task) => task.id === moved.taskId)) return;
    movedRow.current = null;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    for (const id of [...moved.next.map(moveButtonId), CLEAR_ID]) {
      const control = document.getElementById(id);
      if (control !== null) return control.focus();
    }
  }, [tasks]);
  async function move(key: string, columns: TaskList["columns"], choice: MoveChoice, id: string) {
    const at = tasks?.findIndex((task) => task.id === id) ?? -1;
    const around = (tasks ?? []).map((task) => task.id);
    movedRow.current = {
      taskId: id,
      next: [...around.slice(at + 1), ...around.slice(0, Math.max(at, 0)).reverse()],
    };
    try {
      await moveTask.mutateAsync({
        taskId: id,
        columnId: choice.columnId,
        ...(choice.position === "top" ? { afterTaskId: null } : {}),
      });
      const column = columns.find((other) => other.id === choice.columnId);
      announce(board("movedShort", { key, column: column?.name ?? "" }));
    } catch (caught) {
      const gone = apiError(caught).code === "NOT_FOUND";
      toast(
        gone
          ? { message: board("moveGone", { key }) }
          : {
              message: t("moveFailed", { key }),
              action: { label: board("retry"), run: () => void move(key, columns, choice, id) },
            },
      );
    } finally {
      await queryClient.invalidateQueries(trpc.tasks.pathFilter());
    }
  }

  const region = useRef<HTMLElement>(null);
  const prefs = useShortcutPrefs();
  useEffect(() => {
    const element = region.current;
    if (element === null || !write || !prefs.singleKey) return;
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || !(event.target instanceof HTMLElement)) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const id = event.target.closest<HTMLElement>("[data-task-id]")?.dataset.taskId;
      const task = tasks?.find((other) => other.id === id);
      if (task === undefined) return;
      const isKey = (key: string) =>
        event.key.toLowerCase() === key && (!event.shiftKey || /^[0-9]$/.test(key));
      if (isKey(prefs.moveKey)) {
        event.preventDefault();
        setMoveFor(task.id);
      } else if (isKey(prefs.editKey)) {
        event.preventDefault();
        router.push(taskPath(task.key), { scroll: false });
      }
    };
    element.addEventListener("keydown", onKey);
    return () => element.removeEventListener("keydown", onKey);
  }, [prefs, router, tasks, write]);

  const filtered = Object.keys(query).some((name) => name !== "sort" && name !== "direction");
  const clear = () =>
    void setParams({
      asignado: null,
      tag: null,
      prioridad: null,
      categoria: null,
      vence: null,
      subtareas: null,
    });
  const moving = data?.tasks.find((task) => task.id === moveFor);

  return (
    <section ref={region} aria-label={t("region")} className="flex flex-col gap-3">
      {data?.board.archived === true ? (
        <p className="text-muted-foreground">{board("archived")}</p>
      ) : null}
      <ListFilters
        params={params}
        query={query}
        options={options}
        onChange={(change) => void setParams(change)}
      />
      <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2">
        {data === undefined ? null : (
          <output className="text-muted-foreground text-sm">
            {isPlaceholderData
              ? t("loading")
              : t(data.truncated ? "countTruncated" : "count", { count: data.tasks.length })}
          </output>
        )}
        {filtered ? (
          <Button id={CLEAR_ID} variant="ghost" onClick={clear}>
            {t("clear")}
          </Button>
        ) : null}
      </div>
      {error === null ? null : (
        <div className="flex flex-col items-start gap-2">
          <FormMessage kind="error">{t("failed")}</FormMessage>
          <Button variant="secondary" onClick={() => void refetch()}>
            {board("retry")}
          </Button>
        </div>
      )}
      {data === undefined ? null : data.tasks.length === 0 ? (
        <p className="text-muted-foreground">{t(filtered ? "noMatches" : "empty")}</p>
      ) : (
        <ListTable
          list={data}
          tags={options.tags}
          sort={query.sort ?? "position"}
          direction={query.direction ?? "asc"}
          onSort={(orden, sentido) => void setParams({ orden, sentido })}
          onMove={write ? setMoveFor : null}
        />
      )}
      {data === undefined || moving === undefined || !write ? null : (
        <MoveDialog
          card={moving}
          columns={data.columns}
          onClose={closeMove}
          onMove={(choice) => void move(moving.key, data.columns, choice, moving.id)}
        />
      )}
    </section>
  );
}
