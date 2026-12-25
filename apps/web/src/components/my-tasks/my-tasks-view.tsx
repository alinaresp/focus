"use client";

// Mis tareas (FLUJO §6, PRD §7.6): lo asignado y sin terminar, en grupos plegables según cuándo vence.
// Los grupos los decide el servidor con la zona horaria de la cuenta; los vacíos no se muestran. Una
// tarea se abre en su página y se mueve de columna desde aquí; al terminarla, sale de la lista.
import type { DueGroup, MyTask, MyTasks } from "@foco/core";
import { wsChannel } from "@foco/core/realtime-protocol";
import { DUE_GROUPS, GROUP_LIMIT } from "@foco/core/task-list";
import { useQueries, useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { useTRPC } from "../api/trpc";
import { useServerData } from "../api/use-server-data";
import { type BoardLink, useLastBoard } from "../board/last-board";
import { type MoveChoice, MoveDialog } from "../board/move-dialog";
import { cardLinkId, TaskCardView } from "../board/task-card";
import type { CardPerson } from "../board/task-meta";
import { TransferDialog } from "../board/transfer-dialog";
import { moveButtonId, useQuickMove } from "../board/use-quick-move";
import { useLiveTasks } from "../realtime/use-live";
import { FirstProject } from "./first-project";
import { useToasts } from "../ui/toast";
import { Button, buttonClass } from "../ui/button";

const REGION_ID = "tareas-asignadas";
const FALLBACK = [REGION_ID];

export function MyTasksView({
  workspaceId,
  slug,
  boards,
  firstProject,
  initial,
}: {
  workspaceId: string;
  slug: string;
  /** Los tableros que se ven, para el enlace cuando no hay tareas. */
  boards: readonly BoardLink[];
  /** Aún no hay ningún proyecto y quien mira puede crearlo. */
  firstProject: boolean;
  initial: MyTasks;
}) {
  const t = useTranslations("myTasks");
  const trpc = useTRPC();
  // Solo se llega aquí con un workspace propio (nunca como guest), así que su canal se puede oír.
  const options = trpc.tasks.mine.queryOptions({ workspaceId });
  const { data } = useQuery({
    ...options,
    initialData: initial,
    // Es la pantalla que se deja abierta: al volver a ella, «Hoy» puede ser ya otro día.
    refetchOnWindowFocus: true,
  });
  useServerData(options.queryKey, initial);
  useLiveTasks([wsChannel(workspaceId)]);
  const mine = data ?? initial;
  const quick = useQuickMove(mine, FALLBACK);
  const { moveFor, openMove, closeMove, move, recoverFocus } = quick;
  const [moving, setMoving] = useState<MyTask | null>(null);
  const shown = DUE_GROUPS.filter((group) => mine.groups[group].length > 0);
  const lastBoard = useLastBoard(slug, boards);

  return (
    <section
      id={REGION_ID}
      tabIndex={-1}
      aria-label={t("region")}
      className="flex flex-col gap-6 outline-offset-4"
    >
      {shown.length === 0 && firstProject ? (
        <FirstProject workspaceId={workspaceId} slug={slug} />
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-muted-foreground">{t("empty")}</p>
          {lastBoard === null ? null : (
            <Link href={lastBoard.path} prefetch={false} className={buttonClass("secondary")}>
              {t("openBoard")}
              <span dir="auto" className="min-w-0 truncate" data-user-content>
                {lastBoard.name}
              </span>
            </Link>
          )}
        </div>
      ) : (
        shown.map((group) => (
          <Group
            key={group}
            workspaceId={workspaceId}
            group={group}
            first={mine}
            onChanged={recoverFocus}
            onMove={(task) => {
              setMoving(task);
              openMove(task.id);
            }}
          />
        ))
      )}
      {moving === null || moveFor !== moving.id ? null : quick.transferring ? (
        <TransferDialog
          task={moving}
          save={(send) => quick.save(moving.id, send)}
          onClose={closeMove}
          onDone={(name) => quick.transferred(moving, name)}
        />
      ) : (
        <MoveFromHome
          key={moving.id}
          task={moving}
          onClose={closeMove}
          onMove={(columns, choice) => void move(moving, columns, choice)}
          onTransfer={quick.openTransfer}
        />
      )}
    </section>
  );
}

function Group({
  workspaceId,
  group,
  first,
  onChanged,
  onMove,
}: {
  workspaceId: string;
  group: DueGroup;
  /** La primera página, que trae todos los grupos. */
  first: MyTasks;
  /** Las tareas mostradas han cambiado: una de otra página puede haberse ido con el foco. */
  onChanged: () => void;
  onMove: (task: MyTask) => void;
}) {
  const t = useTranslations("myTasks");
  const names = useTranslations("list.dueGroup");
  const board = useTranslations("board");
  const trpc = useTRPC();
  const id = useId();
  const [open, setOpen] = useState(true);
  // Más allá de la primera página, se piden de una en una con «Ver más».
  const [extra, setExtra] = useState(0);
  const pages = useQueries({
    queries: Array.from({ length: extra }, (_, i) => ({
      ...trpc.tasks.mine.queryOptions({ workspaceId, group, offset: (i + 1) * GROUP_LIMIT }),
      refetchOnWindowFocus: true,
    })),
  });
  const loaded = [first, ...pages.flatMap((page) => page.data ?? [])];
  // Una tarea que cambia de sitio entre dos páginas puede llegar en las dos.
  const tasks = [
    ...new Map(
      loaded.flatMap((page) => page.groups[group]).map((task) => [task.id, task]),
    ).values(),
  ];
  const shownIds = tasks.map((task) => task.id).join();
  useEffect(onChanged, [onChanged, shownIds]);
  const people = new Map<string, CardPerson>(
    loaded.flatMap((page) => page.people).map((person) => [person.userId, person]),
  );
  const loading = pages.some((page) => page.isLoading);
  const failed = pages.find((page) => page.isError && page.data === undefined);
  const more = loaded.at(-1)!.more[group];

  // Tras «Ver más», el foco va a la primera de las nuevas: el botón puede haber desaparecido.
  const seen = useRef<number | null>(null);
  const firstNew = seen.current === null ? undefined : tasks[seen.current];
  useEffect(() => {
    if (firstNew === undefined) return;
    seen.current = null;
    document.getElementById(cardLinkId(firstNew.key))?.focus();
  }, [firstNew]);

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-base font-semibold">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="hover:bg-muted -ml-2 inline-flex min-h-11 items-center gap-2 rounded-control px-2"
        >
          <ChevronDown
            aria-hidden="true"
            className={`size-5 transition-transform duration-150 ${open ? "" : "-rotate-90"}`}
          />
          {names(group)}
          <span className="text-muted-foreground text-sm font-normal">
            <span aria-hidden="true" data-user-content>
              {more ? `${tasks.length}+` : tasks.length}
            </span>
            <span className="sr-only">
              {t(more ? "countMore" : "count", { count: tasks.length })}
            </span>
          </span>
        </button>
      </h2>
      <div
        id={id}
        hidden={!open}
        className="appear flex flex-col items-start gap-3 [&[hidden]]:hidden"
      >
        <ul className="grid w-full grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {tasks.map((task) => (
            <li key={task.id} className="min-w-0">
              <TaskCardView
                card={task}
                people={people}
                parentTitle={task.parentTitle}
                actions={
                  <button
                    id={moveButtonId(task.id)}
                    type="button"
                    className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-11 items-center justify-center rounded-control"
                    aria-label={board("moveTitle", { key: task.key })}
                    title={board("moveTitle", { key: task.key })}
                    onClick={() => onMove(task)}
                  >
                    <ArrowRightLeft aria-hidden="true" className="size-5" />
                  </button>
                }
              />
            </li>
          ))}
        </ul>
        {failed === undefined ? null : <FormMessage kind="error">{t("moreFailed")}</FormMessage>}
        {more || failed !== undefined ? (
          <Button
            variant="secondary"
            aria-disabled={loading}
            onClick={() => {
              if (loading) return;
              seen.current = tasks.length;
              if (failed === undefined) setExtra(extra + 1);
              else void failed.refetch();
            }}
          >
            {t(loading ? "loadingMore" : "showMore")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** «Mover a» necesita las columnas del tablero de la tarea, que Mis tareas no trae: las pide. */
function MoveFromHome({
  task,
  onClose,
  onMove,
  onTransfer,
}: {
  task: MyTask;
  onClose: () => void;
  onMove: (columns: readonly { id: string; name: string }[], choice: MoveChoice) => void;
  onTransfer: () => void;
}) {
  const board = useTranslations("board");
  const trpc = useTRPC();
  const { toast } = useToasts();
  const { data, isError } = useQuery(trpc.tasks.get.queryOptions({ taskId: task.id }));
  const columns = useMemo(
    () => data?.options.columns.map((column) => ({ id: column.columnId, name: column.name })),
    [data],
  );
  // Sin columnas no hay adónde: se perdió el acceso, o el permiso, después de cargar la lista.
  const impossible = isError || columns?.length === 0;
  useEffect(() => {
    if (!impossible) return;
    toast({ message: board("moveNotDone", { key: task.key }) });
    onClose();
  }, [board, impossible, onClose, task.key, toast]);
  return columns === undefined || columns.length === 0 ? null : (
    <MoveDialog
      card={task}
      columns={columns}
      onClose={onClose}
      onMove={(choice) => onMove(columns, choice)}
      onTransfer={data?.allowed.transfer === true ? onTransfer : null}
    />
  );
}
