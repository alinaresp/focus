"use client";

// Vista de lista de un tablero (PRD §7.5, FLUJO §7): una tabla virtualizada con las tareas que pasan
// los filtros, en el orden elegido. Filtros y orden viven en la URL (params.ts); filtra y ordena el
// servidor. Se puede mover una tarea de columna sin salir de la lista; el resto se hace en la tarea.
import { boardChannel } from "@foco/core/realtime-protocol";
import type { TaskFilterOptions, TaskList, TaskListQuery } from "@foco/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { useEffect, useMemo, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { useTRPC } from "../api/trpc";
import { useServerData } from "../api/use-server-data";
import { useOnBoard, VIEW_REGION_ID } from "../board/board-place";
import { MoveDialog } from "../board/move-dialog";
import { isTrashKey, isTyping, useShortcutPrefs } from "../board/shortcuts";
import { TransferDialog } from "../board/transfer-dialog";
import { useQuickMove } from "../board/use-quick-move";
import { taskPath } from "../shell/paths";
import { useLiveTasks } from "../realtime/use-live";
import { Button } from "../ui/button";
import { ListFilters } from "./list-filters";
import { ListTable } from "./list-table";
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
const FALLBACK = [CLEAR_ID, VIEW_REGION_ID];
const sameQuery = (a: TaskListQuery, b: TaskListQuery) => JSON.stringify(a) === JSON.stringify(b);

function BoardList({ boardId, initial, initialQuery, initialOptions }: ListViewProps) {
  const t = useTranslations("list");
  const board = useTranslations("board");
  const trpc = useTRPC();
  const router = useRouter();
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
  useLiveTasks([boardChannel(boardId)]);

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
  const tasks = data?.tasks;
  const quick = useQuickMove(tasks, FALLBACK);
  const { moveFor, openMove, closeMove, move, trash } = quick;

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
        openMove(task.id);
      } else if (isKey(prefs.editKey)) {
        event.preventDefault();
        router.push(taskPath(task.key), { scroll: false });
      } else if (isTrashKey(event, prefs)) {
        event.preventDefault();
        void trash(task);
      }
    };
    element.addEventListener("keydown", onKey);
    return () => element.removeEventListener("keydown", onKey);
  }, [openMove, prefs, router, tasks, trash, write]);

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
    <section
      ref={region}
      id={VIEW_REGION_ID}
      tabIndex={-1}
      aria-label={t("region")}
      className="flex flex-col gap-3 outline-offset-4"
    >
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
              : data.truncated
                ? t("countTruncated", {
                    count: data.tasks.length,
                    total: data.columns.reduce(
                      (sum, column) => sum + column.hidden,
                      data.tasks.length,
                    ),
                  })
                : t("count", { count: data.tasks.length })}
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
          onMove={write ? openMove : null}
        />
      )}
      {data === undefined || moving === undefined || !write ? null : quick.transferring ? (
        <TransferDialog
          task={moving}
          save={(send) => quick.save(moving.id, send)}
          onClose={closeMove}
          onDone={(name) => quick.transferred(moving, name)}
        />
      ) : (
        <MoveDialog
          card={moving}
          columns={data.columns}
          onClose={closeMove}
          onMove={(choice) => void move(moving, data.columns, choice)}
          onTransfer={quick.openTransfer}
        />
      )}
    </section>
  );
}
