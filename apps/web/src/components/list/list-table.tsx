"use client";

// Tabla de la lista: TanStack Table define columnas y orden (lo aplica el servidor) y TanStack
// Virtual pinta solo las filas a la vista, con el scroll de la página. Sigue siendo una <table>: el
// sitio de las filas que faltan lo ocupan filas vacías, y `aria-rowcount`/`aria-rowindex` dicen
// cuántas hay. Por debajo de 1280 px los metadatos van bajo el título.
import type { TaskCard, TaskList } from "@foco/core";
import {
  createColumnHelper,
  FlexRender,
  rowSortingFeature,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { defaultRangeExtractor, type Range, useWindowVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowRightLeft, ArrowUp } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CategoryIcon } from "../board/category-icon";
import { cardLinkId } from "../board/task-card";
import { Assignees, type CardPerson, DueChip, PriorityLabel, Progress } from "../board/task-meta";
import { taskPath } from "../shell/paths";
import type { BoardParams } from "./params";

type Sort = NonNullable<BoardParams["orden"]>;
type Direction = NonNullable<BoardParams["sentido"]>;

/** Id del botón «Mover a» de una fila: al cerrar el diálogo, el foco vuelve a él. */
export const moveButtonId = (taskId: string) => `mover-${taskId}`;

const ROW_HEIGHT = 64;
const features = tableFeatures({ rowSortingFeature });
const helper = createColumnHelper<typeof features, TaskCard>();

/** Ancho y desde qué ancho de pantalla se ve cada columna; el título ocupa el resto. */
const COLUMN_CLASS: Record<string, string> = {
  key: "w-24",
  title: "",
  position: "hidden w-40 xl:table-cell",
  priority: "hidden w-28 xl:table-cell",
  due: "hidden w-44 xl:table-cell",
  tags: "hidden w-44 2xl:table-cell",
  assignees: "hidden w-24 md:table-cell",
  actions: "w-14",
};

export function ListTable({
  list,
  tags,
  sort,
  direction,
  onSort,
  onMove,
}: {
  list: TaskList;
  tags: readonly { tagId: string; name: string }[];
  sort: Sort;
  direction: Direction;
  onSort: (sort: Sort, direction: Direction) => void;
  /** Abre «Mover a» para una tarea; `null` si quien mira no puede escribir. */
  onMove: ((taskId: string) => void) | null;
}) {
  const t = useTranslations("list");
  const board = useTranslations("board");
  const people = useMemo(
    () => new Map<string, CardPerson>(list.people.map((person) => [person.userId, person])),
    [list.people],
  );
  const columnsById = useMemo(
    () => new Map(list.columns.map((column) => [column.id, column])),
    [list.columns],
  );
  const tagNames = useMemo(() => new Map(tags.map((tag) => [tag.tagId, tag.name])), [tags]);

  const columns = useMemo(() => {
    const inColumn = (card: TaskCard) => {
      const column = card.columnId === null ? undefined : columnsById.get(card.columnId);
      return column === undefined ? null : (
        <span className="inline-flex max-w-full min-w-0 items-center gap-1">
          <CategoryIcon category={column.category} />
          <span className="truncate" dir="auto" data-user-content>
            {column.name}
          </span>
        </span>
      );
    };
    const tagged = (card: TaskCard) => {
      const names = card.tagIds.flatMap((id) => tagNames.get(id) ?? []);
      return names.length === 0 ? null : (
        <ul aria-label={t("filters.tag")} className="flex min-w-0 flex-wrap gap-1">
          {names.map((name) => (
            <li
              key={name}
              dir="auto"
              className="border-border max-w-full truncate rounded-control border px-2 py-0.5"
              data-user-content
            >
              {name}
            </li>
          ))}
        </ul>
      );
    };
    return helper.columns([
      helper.accessor("key", {
        header: () => t("key"),
        enableSorting: false,
        cell: ({ getValue }) => (
          <span className="text-muted-foreground font-mono text-xs tabular-nums" data-user-content>
            {getValue()}
          </span>
        ),
      }),
      helper.accessor("title", {
        header: () => t("sort.title"),
        cell: ({ row: { original: card } }) => (
          <div className="flex min-w-0 flex-col gap-1">
            <Link
              id={cardLinkId(card.key)}
              href={taskPath(card.key)}
              prefetch={false}
              scroll={false}
              dir="auto"
              // Bajo la cabecera fija no quedaría a la vista al recibir el foco (WCAG 2.4.11).
              className="line-clamp-2 min-h-6 scroll-mt-20 font-semibold wrap-anywhere [unicode-bidi:isolate] hover:underline"
              data-user-content
            >
              {card.title}
            </Link>
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
              {card.parentId === null ? null : (
                <span className="text-muted-foreground">{t("subtask")}</span>
              )}
              <Progress card={card} />
              <div className="contents xl:hidden">
                {inColumn(card)}
                <DueChip card={card} />
                <PriorityLabel priority={card.priority} />
              </div>
              <div className="contents 2xl:hidden">{tagged(card)}</div>
              <div className="contents md:hidden">
                <Assignees ids={card.assigneeIds} people={people} />
              </div>
            </div>
          </div>
        ),
      }),
      helper.accessor("position", {
        header: () => t("column"),
        cell: ({ row }) => inColumn(row.original),
      }),
      helper.accessor("priority", {
        header: () => t("filters.priority"),
        cell: ({ getValue }) => <PriorityLabel priority={getValue()} />,
      }),
      helper.accessor("dueDate", {
        id: "due",
        header: () => t("filters.due"),
        cell: ({ row }) => <DueChip card={row.original} />,
      }),
      helper.display({
        id: "tags",
        header: () => t("filters.tag"),
        cell: ({ row }) => tagged(row.original),
      }),
      helper.display({
        id: "assignees",
        header: () => board("assignees"),
        cell: ({ row }) => <Assignees ids={row.original.assigneeIds} people={people} />,
      }),
      ...(onMove === null
        ? []
        : [
            helper.display({
              id: "actions",
              header: () => <span className="sr-only">{t("actions")}</span>,
              cell: ({ row: { original: card } }) => (
                <button
                  id={moveButtonId(card.id)}
                  type="button"
                  className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-11 scroll-mt-20 items-center justify-center rounded-control"
                  aria-label={board("moveTitle", { key: card.key })}
                  title={board("moveTitle", { key: card.key })}
                  onClick={() => onMove(card.id)}
                >
                  <ArrowRightLeft aria-hidden="true" className="size-5" />
                </button>
              ),
            }),
          ]),
    ]);
  }, [board, columnsById, onMove, people, t, tagNames]);

  const table = useTable({
    features,
    columns,
    data: list.tasks,
    getRowId: (card) => card.id,
    manualSorting: true,
    enableSortingRemoval: false,
    sortDescFirst: false,
    state: { sorting: [{ id: sort, desc: direction === "desc" }] },
    onSortingChange: (updater) => {
      const now = [{ id: sort as string, desc: direction === "desc" }];
      const [next] = typeof updater === "function" ? updater(now) : updater;
      if (next !== undefined) onSort(next.id as Sort, next.desc ? "desc" : "asc");
    },
  });
  const rows = table.getRowModel().rows;

  // Dónde empieza la tabla en la página: cambia al desplegar un filtro.
  const body = useRef<HTMLTableSectionElement>(null);
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      if (body.current !== null) {
        setTop(Math.round(body.current.getBoundingClientRect().top + window.scrollY));
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, []);
  // La fila con el foco se conserva aunque salga de la vista: si se quitara, el foco se perdería.
  const [focused, setFocused] = useState<string | null>(null);
  useEffect(() => {
    const element = body.current;
    if (element === null) return;
    const entered = (event: FocusEvent) => {
      const row = (event.target as Element).closest<HTMLElement>("[data-task-id]");
      setFocused(row?.dataset.taskId ?? null);
    };
    const left = () => setFocused(null);
    element.addEventListener("focusin", entered);
    element.addEventListener("focusout", left);
    return () => {
      element.removeEventListener("focusin", entered);
      element.removeEventListener("focusout", left);
    };
  }, []);
  const focusedIndex = focused === null ? -1 : rows.findIndex((row) => row.id === focused);
  const rangeExtractor = useCallback(
    (range: Range) => {
      const visible = defaultRangeExtractor(range);
      return focusedIndex === -1 || visible.includes(focusedIndex)
        ? visible
        : [...visible, focusedIndex].sort((a, b) => a - b);
    },
    [focusedIndex],
  );
  const virtualizer = useWindowVirtualizer<HTMLTableRowElement>({
    count: rows.length,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    scrollMargin: top,
    // Para el HTML del servidor, que no conoce la ventana.
    initialRect: { width: 1280, height: 800 },
    getItemKey: (index) => rows[index]?.id ?? index,
    rangeExtractor,
  });

  const items = virtualizer.getVirtualItems();
  let end = top;
  const spacer = (height: number) =>
    height <= 0 ? null : <tr aria-hidden="true" style={{ height }} />;

  return (
    <table
      aria-label={t("region")}
      aria-rowcount={rows.length + 1}
      className="w-full table-fixed border-collapse text-sm"
    >
      <thead className="bg-background sticky top-0 z-10">
        {table.getHeaderGroups().map((group) => (
          <tr key={group.id} aria-rowindex={1} className="border-border border-b">
            {group.headers.map((header) => {
              const sorted = header.column.getIsSorted();
              const sortable = header.column.getCanSort();
              return (
                <th
                  key={header.id}
                  scope="col"
                  className={`px-2 text-left font-semibold ${COLUMN_CLASS[header.column.id] ?? ""}`}
                  {...(sorted === false
                    ? {}
                    : { "aria-sort": sorted === "asc" ? "ascending" : "descending" })}
                >
                  {sortable ? (
                    <button
                      type="button"
                      className="hover:bg-muted -ml-2 inline-flex min-h-11 items-center gap-1 rounded-control px-2 font-semibold"
                      onClick={() => header.column.toggleSorting()}
                    >
                      <FlexRender header={header} />
                      {sorted === false ? null : sorted === "asc" ? (
                        <ArrowUp aria-hidden="true" className="size-4" />
                      ) : (
                        <ArrowDown aria-hidden="true" className="size-4" />
                      )}
                    </button>
                  ) : (
                    <FlexRender header={header} />
                  )}
                </th>
              );
            })}
          </tr>
        ))}
      </thead>
      <tbody ref={body}>
        {items.map((item) => {
          const row = rows[item.index];
          if (row === undefined) return null;
          const gap = item.start - end;
          end = item.end;
          return (
            <Fragment key={item.key}>
              {spacer(gap)}
              <tr
                ref={virtualizer.measureElement}
                data-index={item.index}
                data-task-id={row.id}
                aria-rowindex={item.index + 2}
                className="border-border hover:bg-muted border-b"
              >
                {row.getAllCells().map((cell) => (
                  <td
                    key={cell.id}
                    className={`px-2 py-2 align-middle ${COLUMN_CLASS[cell.column.id] ?? ""}`}
                  >
                    <FlexRender cell={cell} />
                  </td>
                ))}
              </tr>
            </Fragment>
          );
        })}
        {spacer(top + virtualizer.getTotalSize() - end)}
      </tbody>
    </table>
  );
}
