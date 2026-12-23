"use client";

// Transferir (FLUJO §10): proyecto, tablero y columna. Solo ofrece los destinos que da
// `tasks.destinations`; la columna propuesta es la primera de la misma categoría y, si el tablero no
// tiene ninguna, hay que elegirla. Si el servidor lo rechaza, el diálogo sigue abierto y lo explica.
import type { TaskDestination, TaskDestinations } from "@foco/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { useTRPC } from "../api/trpc";
import type { Save } from "../task/use-task";
import { Button } from "../ui/button";
import { closeModal } from "../ui/exit";
import { sheetClass, useModal } from "../ui/use-modal";

interface Pick {
  projectId: string;
  boardId: string;
  /** Vacía: hay que elegirla. */
  columnId: string;
}

const pickBoard = (projectId: string, board: TaskDestination): Pick => ({
  projectId,
  boardId: board.boardId,
  columnId: board.columnId ?? "",
});

/** Lo que se propone al abrir: el proyecto de la tarea o, si no tiene otro tablero, el primero. */
function propose({ projects }: TaskDestinations): Pick | null {
  const project = projects.find((other) => other.current) ?? projects[0];
  const board = project?.boards[0];
  return project === undefined || board === undefined ? null : pickBoard(project.projectId, board);
}

function Choice({
  label,
  value,
  options,
  onChange,
  placeholder,
  error,
}: {
  label: string;
  value: string;
  options: readonly { id: string; name: string }[];
  onChange: (id: string) => void;
  /** Opción vacía mientras no haya nada elegido. */
  placeholder: string;
  error?: string | undefined;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <select
        id={id}
        value={value}
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        onChange={(event) => onChange(event.target.value)}
        className="border-input bg-card min-h-12 w-full rounded-control border px-3"
      >
        {value !== "" ? null : (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((option) => (
          <option key={option.id} value={option.id} data-user-content>
            {option.name}
          </option>
        ))}
      </select>
      {error === undefined ? null : (
        <p id={`${id}-error`} className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  );
}

export function TransferDialog({
  task,
  save,
  onDone,
  onClose,
}: {
  task: { id: string; key: string };
  /** Por dónde se envía: tras los cambios que quien lo abre tenga pendientes. */
  save: Save;
  /** Transferida, antes de releer: `board` es el nombre del tablero de destino. */
  onDone: (board: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("transfer");
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const id = useId();
  const dialog = useModal(onClose);
  const transfer = useMutation(trpc.tasks.transfer.mutationOptions());
  const { data, isError, isFetching, refetch } = useQuery({
    ...trpc.tasks.destinations.queryOptions({ taskId: task.id }),
    // Los permisos y las columnas pueden haber cambiado desde la última vez que se abrió.
    staleTime: 0,
    gcTime: 0,
  });
  // La propuesta vale solo al abrir. Si lo elegido deja de existir (otra sesión lo borró) queda vacío
  // y hay que elegir de nuevo: nunca se cambia por otro destino sin que nadie lo pida.
  const [pick, setPick] = useState<Pick | null>(null);
  if (pick === null && data !== undefined) {
    const proposal = propose(data);
    if (proposal !== null) setPick(proposal);
  }
  const [problem, setProblem] = useState<"missing" | "gone" | "failed" | null>(null);
  const [sending, setSending] = useState(false);

  const projects = data?.projects ?? [];
  const project = projects.find((other) => other.projectId === pick?.projectId);
  const board = project?.boards.find((other) => other.boardId === pick?.boardId);
  const column = board?.columns.find((other) => other.columnId === pick?.columnId);
  const missing = problem === "missing";

  // Mientras se envía no se puede cancelar: Escape no lo cierra. Si el navegador lo cierra igual, al
  // terminar no se toca el diálogo que se haya abierto después.
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const element = dialog.current;
    if (!sending || element === null) return;
    const stay = (event: Event) => event.preventDefault();
    element.addEventListener("cancel", stay);
    return () => element.removeEventListener("cancel", stay);
  }, [dialog, sending]);

  // El foco pasa a la primera elección cuando llegan los destinos.
  const ready = data !== undefined;
  useEffect(() => {
    if (ready) dialog.current?.querySelector<HTMLElement>("select")?.focus();
  }, [dialog, ready]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    if (board === undefined || column === undefined) {
      setProblem("missing");
      const empty = [...(dialog.current?.querySelectorAll("select") ?? [])].find(
        (select) => select.value === "",
      );
      empty?.focus();
      return;
    }
    setProblem(null);
    setSending(true);
    const reason = await save(() =>
      transfer.mutateAsync({
        taskId: task.id,
        boardId: board.boardId,
        columnId: column.columnId,
      }),
    );
    setSending(false);
    if (reason !== null) {
      setProblem(reason === "gone" ? "gone" : "failed");
      // Lo que se ofrecía puede haber dejado de valer.
      void refetch();
      return;
    }
    onDone(board.name);
    if (alive.current) onClose();
    void queryClient.invalidateQueries(trpc.tasks.pathFilter());
  }

  return (
    <dialog ref={dialog} aria-labelledby={`${id}-titulo`} className={sheetClass}>
      <form method="dialog" noValidate onSubmit={submit} className="flex flex-col gap-4">
        <h2 id={`${id}-titulo`} className="text-lg font-semibold">
          {t("title", { key: task.key })}
        </h2>
        {data === undefined ? (
          isError && !isFetching ? (
            <FormMessage kind="error">{t("loadFailed")}</FormMessage>
          ) : (
            <p className="text-muted-foreground">{t("loading")}</p>
          )
        ) : projects.length === 0 ? (
          <p>{t("empty")}</p>
        ) : (
          <>
            <Choice
              label={t("project")}
              value={project?.projectId ?? ""}
              options={projects.map((other) => ({ id: other.projectId, name: other.name }))}
              placeholder={t("chooseProject")}
              error={missing && project === undefined ? t("required") : undefined}
              onChange={(next) => {
                const first = projects.find((other) => other.projectId === next)?.boards[0];
                if (first !== undefined) setPick(pickBoard(next, first));
                setProblem(null);
              }}
            />
            {project === undefined ? null : (
              <Choice
                label={t("board")}
                value={board?.boardId ?? ""}
                options={project.boards.map((other) => ({ id: other.boardId, name: other.name }))}
                placeholder={t("chooseBoard")}
                error={missing && board === undefined ? t("required") : undefined}
                onChange={(next) => {
                  const chosen = project.boards.find((other) => other.boardId === next);
                  if (chosen !== undefined) setPick(pickBoard(project.projectId, chosen));
                  setProblem(null);
                }}
              />
            )}
            {project === undefined || board === undefined ? null : (
              <Choice
                label={t("column")}
                value={column?.columnId ?? ""}
                options={board.columns.map((other) => ({ id: other.columnId, name: other.name }))}
                placeholder={t("chooseColumn")}
                error={
                  missing && column === undefined
                    ? t(board.columnId === null ? "columnRequired" : "required")
                    : undefined
                }
                onChange={(next) => {
                  setPick({
                    projectId: project.projectId,
                    boardId: board.boardId,
                    columnId: next,
                  });
                  setProblem(null);
                }}
              />
            )}
            <p className="text-muted-foreground text-sm">{t("keeps")}</p>
          </>
        )}
        {problem === "gone" || problem === "failed" ? (
          <FormMessage kind="error">{t(problem)}</FormMessage>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {projects.length === 0 ? null : (
            <Button type="submit" aria-disabled={sending}>
              {t(sending ? "sending" : "submit")}
            </Button>
          )}
          {data === undefined && isError && !isFetching ? (
            <Button onClick={() => void refetch()}>{t("retry")}</Button>
          ) : null}
          <Button
            variant="ghost"
            aria-disabled={sending}
            onClick={() => {
              if (!sending) closeModal(dialog.current);
            }}
          >
            {t("cancel")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
