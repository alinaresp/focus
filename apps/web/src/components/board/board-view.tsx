"use client";

// Vista de tablero (FLUJO §7, DESIGN-SYSTEM §5–§6): columnas con icono de categoría, nombre,
// contador y «+ Tarea»; tarjetas en orden de posición. Hace scroll horizontal dentro de su
// contenedor, nunca la página. Owner y admin gestionan columnas desde el menú de su cabecera. Lo que
// se ofrece sale de `allowed`, que decide `core`; cada acción se vuelve a comprobar allí. Quien puede
// escribir arrastra tarjetas (drag.tsx): el movimiento se pinta al instante y, si el servidor lo
// rechaza, la tarjeta vuelve a su sitio y un toast da el motivo y «Reintentar» (DESIGN-SYSTEM §9).
import { monitorForElements } from "@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { autoScrollForElements } from "@atlaskit/pragmatic-drag-and-drop-auto-scroll/element";
import { boardChannel } from "@foco/core/realtime-protocol";
import type { TaskList } from "@foco/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { apiError } from "../api/errors";
import { useTRPC } from "../api/trpc";
import { useServerData } from "../api/use-server-data";
import { holdRefresh } from "../realtime/refresh";
import { useLiveTasks, useRefreshTasks } from "../realtime/use-live";
import { taskPath } from "../shell/paths";
import { reasonOf, sendInTurn } from "../task/use-task";
import { useEscape } from "../shell/use-escape";
import { Button } from "../ui/button";
import { TextField } from "../ui/text-field";
import { focusAfterClose } from "../ui/focus-soon";
import { useToasts } from "../ui/toast";
import { VIEW_REGION_ID } from "./board-place";
import { CategoryIcon } from "./category-icon";
import { CardSlot, ColumnTarget, dropPlace, isCardDrag } from "./drag";
import { type MoveChoice, MoveDialog } from "./move-dialog";
import type { SendQueue } from "./send-queue";
import { isTrashKey, isTyping, useShortcutPrefs } from "./shortcuts";
import { ColumnDots } from "./column-dots";
import { Relocation } from "./relocation";
import { TaskCardView } from "./task-card";
import type { CardPerson } from "./task-meta";
import { TransferDialog } from "./transfer-dialog";
import { useTrash } from "./use-trash";

type Column = TaskList["columns"][number];
/** Destino de un movimiento, calculado con el tablero del momento; `null`, nada que mover. Tras
 * `"next"`, la que tenga debajo, que no se enseña. */
type MovePlan = (
  current: TaskList,
  card: TaskList["tasks"][number],
) => { columnId: string; afterTaskId: string | null | undefined } | null;
type Category = "not_started" | "active" | "done" | "closed";
const CATEGORIES: readonly Category[] = ["not_started", "active", "done", "closed"];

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
  const router = useRouter();
  const prefix = useId();
  const listOptions = trpc.tasks.list.queryOptions({ boardId });
  const { data } = useQuery({ ...listOptions, initialData: initial });
  useServerData(listOptions.queryKey, initial);
  useLiveTasks([boardChannel(boardId)]);
  const board = data ?? initial;
  const { write, manageColumns } = board.allowed;
  const { toast, announce } = useToasts();
  // Identidad de este tablero montado: un destino solo acepta tarjetas suyas.
  const [instance] = useState(() => Symbol("tablero"));
  const scroller = useRef<HTMLElement>(null);
  const ownMove = useRef(false);
  const refreshTasks = useRefreshTasks();
  const moveTask = useMutation(trpc.tasks.move.mutationOptions());
  // Los movimientos van en cola, uno tras otro: el siguiente partiría de un estado que el servidor
  // aún no tiene, y deshacer uno restauraría también los demás. Ninguno se pierde (un Alt+↑ justo
  // tras un Alt+↓ se aplica cuando el primero termina).
  const queue = useRef<Promise<void>>(Promise.resolve());
  const retry = useRef<(taskId: string, plan: MovePlan, focusId?: string) => void>(() => {});
  // Control que recupera el foco cuando el tablero se pinta con el movimiento (la caché avisa en
  // otra vuelta del bucle de eventos, así que se hace en un efecto, no al escribirla). Solo si el foco
  // se perdió al cambiar la tarjeta de lista: quien ya está en otro control no lo pierde.
  const focusAfter = useRef<string | null>(null);
  useEffect(() => {
    if (focusAfter.current === null) return;
    const active = document.activeElement;
    if (active === null || active === document.body) {
      document.getElementById(focusAfter.current)?.focus();
    }
    focusAfter.current = null;
  }, [board.tasks]);

  /** Mueve en la caché, llama al servidor y, si falla, deshace y avisa con «Reintentar». */
  const runMove = useCallback(
    async (
      taskId: string,
      /** El destino se calcula al salir de la cola, con el tablero que dejó el movimiento anterior. */
      plan: MovePlan,
      /** Control que recupera el foco tras pintar el movimiento (la tarjeta cambia de lista). */
      focusId?: string,
    ) => {
      const key = listOptions.queryKey;
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<TaskList>(key);
      const card = before?.tasks.find((task) => task.id === taskId);
      if (before === undefined || card === undefined) return;
      const target = plan(before, card);
      if (target === null) return;
      const { columnId, afterTaskId } = target;
      const rest = before.tasks.filter((task) => task.id !== taskId);
      const inColumn = rest.filter((task) => task.columnId === columnId);
      let at: number;
      if (afterTaskId === undefined || afterTaskId === "next") {
        const last = inColumn.at(-1);
        at = last === undefined ? rest.length : rest.indexOf(last) + 1;
      } else if (afterTaskId === null) {
        const first = inColumn[0];
        at = first === undefined ? rest.length : rest.indexOf(first);
      } else {
        at = rest.findIndex((task) => task.id === afterTaskId) + 1;
      }
      const moved = { ...card, columnId };
      const tasks = [...rest.slice(0, at), moved, ...rest.slice(at)];
      ownMove.current = true;
      queryClient.setQueryData<TaskList>(key, { ...before, tasks });
      if (focusId !== undefined) focusAfter.current = focusId;
      try {
        await sendInTurn(taskId, () =>
          moveTask.mutateAsync({
            taskId,
            columnId,
            ...(afterTaskId === undefined ? {} : { afterTaskId }),
          }),
        );
        // Al releer puede quedar más allá de lo que se enseña y llevarse el foco: va a su columna, a un
        // control que no es otra tarjeta, para que repetir el atajo no mueva la que ocupa su sitio.
        if (focusId !== undefined) focusAfter.current = `${prefix}-nueva-${columnId}`;
        const column = before.columns.find((c) => c.id === columnId);
        const siblings = tasks.filter((task) => task.columnId === columnId);
        // Con tarjetas suyas sin mostrar, la posición no se conoce.
        announce(
          (column?.hidden ?? 0) > 0
            ? t("movedShort", { key: card.key, column: column?.name ?? "" })
            : t("moved", {
                key: card.key,
                column: column?.name ?? "",
                position: siblings.indexOf(moved) + 1,
                total: siblings.length,
              }),
        );
      } catch (error) {
        queryClient.setQueryData<TaskList>(key, before);
        if (focusId !== undefined) focusAfter.current = focusId;
        const { code } = apiError(error);
        if (code === "NOT_FOUND") {
          // La tarea, la columna o la tarjeta de referencia ya no están: reintentar lo mismo no
          // sirve; si había referencia, se suelta de nuevo con el tablero al día.
          toast({
            message: t(
              typeof afterTaskId === "string" && afterTaskId !== "next"
                ? "movePlaceGone"
                : "moveGone",
              {
                key: card.key,
              },
            ),
          });
        } else {
          toast({
            message: t("moveFailed", { key: card.key }),
            action: {
              label: t("retry"),
              // A la cola, como cualquier otro movimiento.
              run: () => void retry.current(taskId, plan, focusId),
            },
          });
        }
      } finally {
        await queryClient.invalidateQueries({ queryKey: key });
        // Sigue ahí, con su foco. Si no se pudo releer, aún no se sabe: lo dirá la próxima lectura.
        const now = queryClient.getQueryState<TaskList>(key);
        const kept = now?.data?.tasks.some((task) => task.id === taskId) === true;
        if (kept && !now.isInvalidated) focusAfter.current = null;
      }
    },
    [announce, listOptions.queryKey, moveTask, prefix, queryClient, t, toast],
  );
  const moveCard = useCallback(
    (...args: Parameters<typeof runMove>): Promise<void> => {
      queue.current = queue.current.then(async () => {
        // Desde antes de pintarlo hasta que se relee: nada ajeno lo deshace en pantalla.
        const release = holdRefresh();
        try {
          await runMove(...args);
        } finally {
          release();
        }
      });
      return queue.current;
    },
    [runMove],
  );
  useEffect(() => {
    retry.current = (...args) => void moveCard(...args);
  }, [moveCard]);
  /** Por la misma cola que los movimientos: uno pendiente llega antes de que la tarea se vaya. */
  const inQueue: SendQueue = useCallback((taskId, send) => {
    const job = queue.current.then(async () => {
      try {
        await sendInTurn(taskId, send);
        return null;
      } catch (error) {
        return reasonOf(error);
      }
    });
    queue.current = job.then(() => undefined);
    return job;
  }, []);

  useEffect(() => {
    const element = scroller.current;
    if (element === null || !write) return;
    return combine(
      autoScrollForElements({
        element,
        canScroll: ({ source }) => isCardDrag(source.data, instance),
      }),
      monitorForElements({
        canMonitor: ({ source }) => isCardDrag(source.data, instance),
        onDrop: ({ source, location }) => {
          const place = dropPlace(location.current.dropTargets);
          const taskId = source.data.taskId as string;
          if (place === null || place.card?.taskId === taskId) return;
          const { columnId, card: over } = place;
          // La vecina se busca al salir de la cola: un movimiento anterior puede habérsela llevado.
          void moveCard(taskId, (current, card) => {
            const own = current.tasks.filter((task) => task.columnId === columnId);
            const others = own.filter((task) => task.id !== taskId);
            let after: string | null | undefined;
            if (over !== null) {
              const index = others.findIndex((task) => task.id === over.taskId);
              // Si la tarjeta señalada ya no está, el servidor lo dice y un toast lo explica.
              if (over.edge === "bottom" || index === -1) after = over.taskId;
              else after = index === 0 ? null : others[index - 1]!.id;
            }
            // Soltar en su mismo sitio no es un movimiento.
            if (card.columnId === columnId) {
              const index = own.findIndex((task) => task.id === taskId);
              const previous = index <= 0 ? null : own[index - 1]!.id;
              if (after === previous || (after === undefined && index === own.length - 1)) {
                return null;
              }
            }
            return { columnId, afterTaskId: after };
          });
        },
      }),
    );
  }, [instance, moveCard, write]);

  // Las tarjetas no se mueven bajo el puntero mientras se arrastra una. En su propio efecto: el de
  // arriba se rehace si el tablero se pinta a mitad del arrastre, y soltaría lo retenido.
  useEffect(() => {
    const element = scroller.current;
    const tasks = trpc.tasks.pathFilter();
    let release: (() => void) | null = null;
    let interrupted = false;
    const settle = () => {
      release?.();
      release = null;
      if (interrupted) refreshTasks();
      interrupted = false;
    };
    const stop = monitorForElements({
      canMonitor: ({ source }) => isCardDrag(source.data, instance),
      onDragStart: () => {
        release ??= holdRefresh();
        // El ajuste a columna del móvil frenaría el desplazamiento automático del arrastre.
        element?.setAttribute("data-dragging", "");
        // Una lectura que ya viajaba llegaría a mitad del arrastre: se repite al soltar.
        if (queryClient.isFetching(tasks) === 0) return;
        interrupted = true;
        void queryClient.cancelQueries(tasks);
      },
      // Tras soltar: si se movió algo, su envío ya retiene por su cuenta.
      onDrop: () => {
        element?.removeAttribute("data-dragging");
        setTimeout(settle);
      },
    });
    return () => {
      stop();
      settle();
    };
  }, [instance, queryClient, refreshTasks, trpc]);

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

  // Menú `⋯` de una tarjeta y diálogo «Mover a» (FLUJO §8). Al cerrar cualquiera de los dos, el
  // foco vuelve al botón `⋯` de la tarjeta.
  const cardButton = useCallback((taskId: string) => `${prefix}-tarjeta-${taskId}`, [prefix]);
  const [cardMenu, setCardMenu] = useState<string | null>(null);
  const [moveFor, setMoveFor] = useState<string | null>(null);
  const [transferFor, setTransferFor] = useState<string | null>(null);
  useEscape(
    cardMenu !== null,
    useCallback(() => {
      if (cardMenu !== null) document.getElementById(cardButton(cardMenu))?.focus();
      setCardMenu(null);
    }, [cardMenu, cardButton]),
  );
  const closeMove = useCallback(() => {
    setMoveFor((current) => {
      if (current !== null) {
        focusAfterClose(cardButton(current));
      }
      return null;
    });
  }, [cardButton]);

  const closeTransfer = useCallback(() => {
    setTransferFor((current) => {
      if (current !== null) {
        focusAfterClose(cardButton(current));
      }
      return null;
    });
  }, [cardButton]);

  /** El control que hereda el foco si la tarjeta deja el tablero: la siguiente de su columna, la
   * anterior o, si se queda vacía, «+ Tarea». */
  const heir = useCallback(
    (current: TaskList, taskId: string): string => {
      const columnId = current.tasks.find((task) => task.id === taskId)?.columnId;
      const own = current.tasks.filter((task) => task.columnId === columnId);
      const index = own.findIndex((task) => task.id === taskId);
      const next = own[index + 1] ?? own[index - 1];
      return next === undefined ? `${prefix}-nueva-${columnId}` : cardButton(next.id);
    },
    [cardButton, prefix],
  );

  const { send: sendToTrash, trashed, failed: trashFailed } = useTrash();
  const trashCard = useCallback(
    async (taskId: string) => {
      const card = queryClient
        .getQueryData<TaskList>(listOptions.queryKey)
        ?.tasks.find((task) => task.id === taskId);
      if (card === undefined) return;
      let trashedAt: string | null = null;
      const reason = await inQueue(taskId, async () => {
        ({ trashedAt } = await sendToTrash({ taskId }));
      });
      if (reason === null) {
        const now = queryClient.getQueryData<TaskList>(listOptions.queryKey);
        if (now !== undefined) focusAfter.current = heir(now, taskId);
        trashed(card, trashedAt, cardButton(taskId));
      } else {
        trashFailed(card, () => void trashAgain.current(taskId));
      }
      await queryClient.invalidateQueries(trpc.tasks.pathFilter());
    },
    [
      cardButton,
      heir,
      inQueue,
      listOptions.queryKey,
      queryClient,
      sendToTrash,
      trashFailed,
      trashed,
      trpc,
    ],
  );
  const trashAgain = useRef(trashCard);
  useEffect(() => {
    trashAgain.current = trashCard;
  }, [trashCard]);

  /** Mueve por «Mover a»: la tarjeta conserva el foco en su botón `⋯`. */
  const moveByChoice = useCallback(
    (taskId: string, choice: MoveChoice) => {
      void moveCard(
        taskId,
        (current) => {
          const own = current.tasks.filter((task) => task.columnId === choice.columnId);
          const index = own.findIndex((task) => task.id === taskId);
          const hidden = current.columns.find((c) => c.id === choice.columnId)?.hidden ?? 0;
          // Ya está ahí: arriba siendo la primera, o abajo siendo la última (si se sabe: puede haber
          // más tarjetas debajo sin mostrar).
          if (
            index !== -1 &&
            (choice.position === "top" ? index === 0 : hidden === 0 && index === own.length - 1)
          ) {
            return null;
          }
          // Abajo es «al final» para el servidor, que conoce la columna entera.
          return {
            columnId: choice.columnId,
            afterTaskId: choice.position === "top" ? null : undefined,
          };
        },
        cardButton(taskId),
      );
    },
    [cardButton, moveCard],
  );

  // Atajos (DESIGN-SYSTEM §7): solo con el foco dentro del tablero, y nunca al escribir
  // (a11y.shortcuts-ignored-in-inputs). Con modificador, siempre; los de una tecla, si están activos.
  const prefs = useShortcutPrefs();
  useEffect(() => {
    const element = scroller.current;
    if (element === null || !write) return;
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || !(event.target instanceof HTMLElement)) return;
      const taskId = event.target.closest<HTMLElement>("[data-task-id]")?.dataset.taskId;
      if (taskId === undefined) return;
      const plain = !event.altKey && !event.ctrlKey && !event.metaKey;
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          const step = event.key === "ArrowLeft" ? -1 : 1;
          // La columna vecina se busca al salir de la cola: dos Alt+→ seguidos avanzan dos.
          void moveCard(
            taskId,
            (current, card) => {
              const index = current.columns.findIndex((column) => column.id === card.columnId);
              const next = index === -1 ? undefined : current.columns[index + step];
              return next === undefined ? null : { columnId: next.id, afterTaskId: null };
            },
            cardButton(taskId),
          );
          return;
        }
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          const up = event.key === "ArrowUp";
          void moveCard(
            taskId,
            (current, card) => {
              if (card.columnId === null) return null;
              const own = current.tasks.filter((task) => task.columnId === card.columnId);
              const index = own.findIndex((task) => task.id === taskId);
              if (!up && index === own.length - 1) {
                const hidden = current.columns.find((c) => c.id === card.columnId)?.hidden ?? 0;
                return hidden === 0 ? null : { columnId: card.columnId, afterTaskId: "next" };
              }
              if (up && index <= 0) return null;
              // Arriba: tras la que va dos por encima; abajo: tras la siguiente.
              const after = up ? (index >= 2 ? own[index - 2]!.id : null) : own[index + 1]!.id;
              return { columnId: card.columnId, afterTaskId: after };
            },
            cardButton(taskId),
          );
          return;
        }
      }
      if ((event.shiftKey && event.key === "F10" && plain) || event.key === "ContextMenu") {
        event.preventDefault();
        setCardMenu(taskId);
        return;
      }
      const isKey = (key: string) =>
        prefs.singleKey &&
        plain &&
        event.key.toLowerCase() === key &&
        // Un dígito puede necesitar Mayús (AZERTY); una letra con Mayús no es el atajo.
        (!event.shiftKey || /^[0-9]$/.test(key));
      if (isKey(prefs.moveKey)) {
        event.preventDefault();
        setCardMenu(null);
        setMoveFor(taskId);
      } else if (isKey(prefs.editKey)) {
        const card = board.tasks.find((task) => task.id === taskId);
        if (card === undefined) return;
        event.preventDefault();
        setCardMenu(null);
        router.push(taskPath(card.key), { scroll: false });
      } else if (isTrashKey(event, prefs)) {
        event.preventDefault();
        setCardMenu(null);
        void trashCard(taskId);
      }
    };
    element.addEventListener("keydown", onKey);
    return () => element.removeEventListener("keydown", onKey);
  }, [board.columns, board.tasks, cardButton, moveCard, prefs, router, trashCard, write]);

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
    <div data-board-view="" className="flex min-h-0 flex-1 flex-col gap-3 max-md:min-h-40">
      {board.board.archived ? <p className="text-muted-foreground">{t("archived")}</p> : null}
      {board.truncated ? <FormMessage kind="info">{t("truncated")}</FormMessage> : null}
      {/* Un fallo sin editor abierto (reordenar columnas) se explica aquí. */}
      {editing === null && errorText !== null ? (
        <FormMessage kind="error">{errorText}</FormMessage>
      ) : null}
      {/* La región desplazable recibe el foco para poder moverla con el teclado aunque no tenga
          controles (un guest con view): WCAG 2.1.1 y la regla scrollable-region-focusable de axe. */}
      <section
        ref={scroller}
        id={VIEW_REGION_ID}
        aria-label={t("columns")}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- región desplazable
        tabIndex={0}
        // `relative`: los textos `sr-only` de dentro son absolutos y, sin él, ensanchan la página.
        className="relative flex min-h-0 flex-1 items-start gap-4 overflow-x-auto overscroll-x-contain max-md:-mx-4 max-md:snap-x max-md:snap-mandatory max-md:scroll-px-4 max-md:px-4 max-md:data-dragging:snap-none md:pb-4"
      >
        <Relocation container={scroller} version={board.tasks} own={ownMove}>
          {board.columns.map((column, index) => {
            const cards = byColumn.get(column.id) ?? [];
            const total = cards.length + column.hidden;
            const menuOpen = manageColumns && menu === column.id;
            return (
              <ColumnTarget key={column.id} board={instance} columnId={column.id} enabled={write}>
                {({ ref, over }) => (
                  <section
                    ref={ref}
                    aria-label={t("columnRegion", { column: column.name })}
                    className={`bg-background flex shrink-0 flex-col gap-2 self-stretch rounded-surface outline-2 transition-colors duration-150 max-md:w-[calc(100%-28px)] max-md:snap-start max-md:scroll-pt-13 max-md:overflow-y-auto max-md:-outline-offset-2 md:w-72 md:outline-offset-4 ${
                      over ? "outline-primary outline-dashed" : "outline-transparent"
                    }`}
                  >
                    <header
                      className={`flex items-center gap-1 rounded-control max-md:sticky max-md:top-0 max-md:z-20 ${
                        over ? "bg-muted" : "bg-background"
                      }`}
                    >
                      <h2 className="flex min-w-0 flex-1 items-center gap-2 font-semibold">
                        <CategoryIcon category={column.category} />
                        <span className="sr-only">
                          {t(`category.${column.category as Category}`)}
                        </span>
                        <span className="truncate" dir="auto" data-user-content>
                          {column.name}
                        </span>
                        <span className="text-muted-foreground text-sm font-normal">
                          <span aria-hidden="true" data-user-content>
                            {total}
                          </span>
                          <span className="sr-only">{t("tasksInColumn", { count: total })}</span>
                        </span>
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
                          onClick={(event) => {
                            setMenu(menuOpen ? null : column.id);
                            // En móvil la cabecera sigue a la vista con la columna bajada, y el menú
                            // se abre arriba del todo.
                            event.currentTarget.closest("section")?.scrollTo({ top: 0 });
                          }}
                        >
                          <MoreHorizontal aria-hidden="true" className="size-5" />
                        </button>
                      ) : null}
                    </header>
                    {menuOpen ? (
                      <ul
                        id={`${prefix}-acciones-${column.id}`}
                        className="appear bg-card flex flex-col rounded-control border border-border p-1"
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
                          ...(index > 0
                            ? [{ label: t("moveLeft"), act: () => move(column, -1) }]
                            : []),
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
                    {column.hidden > 0 ? (
                      <p className="text-muted-foreground px-1 text-sm">
                        {t("columnPartial", { shown: cards.length, total })}
                      </p>
                    ) : null}
                    {total === 0 ? (
                      <p className="text-muted-foreground px-1 text-sm">{t("emptyColumn")}</p>
                    ) : (
                      <ul className="flex flex-col gap-2">
                        {cards.map((card) => (
                          <CardSlot key={card.id} board={instance} taskId={card.id} enabled={write}>
                            {({ dragging }) => (
                              <div data-task-id={card.id} className="flex flex-col gap-1">
                                <TaskCardView
                                  card={card}
                                  people={people}
                                  dragging={dragging}
                                  draggable={write}
                                  actions={
                                    write ? (
                                      <button
                                        id={cardButton(card.id)}
                                        type="button"
                                        className={iconButtonClass}
                                        aria-label={t("cardActions", { key: card.key })}
                                        aria-expanded={cardMenu === card.id}
                                        aria-controls={`${cardButton(card.id)}-menu`}
                                        onClick={() =>
                                          setCardMenu(cardMenu === card.id ? null : card.id)
                                        }
                                      >
                                        <MoreHorizontal aria-hidden="true" className="size-5" />
                                      </button>
                                    ) : null
                                  }
                                />
                                {cardMenu === card.id && write ? (
                                  <ul
                                    id={`${cardButton(card.id)}-menu`}
                                    className="appear bg-card flex flex-col rounded-control border border-border p-1"
                                  >
                                    {[
                                      { label: t("moveTo"), act: () => setMoveFor(card.id) },
                                      { label: t("transfer"), act: () => setTransferFor(card.id) },
                                      {
                                        label: t("trash"),
                                        act: () => {
                                          document.getElementById(cardButton(card.id))?.focus();
                                          void trashCard(card.id);
                                        },
                                      },
                                    ].map((item) => (
                                      <li key={item.label}>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setCardMenu(null);
                                            item.act();
                                          }}
                                          className="flex min-h-11 w-full items-center rounded-control px-2 text-left text-sm hover:bg-muted"
                                        >
                                          {item.label}
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                ) : null}
                              </div>
                            )}
                          </CardSlot>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
              </ColumnTarget>
            );
          })}
        </Relocation>
        {manageColumns ? (
          <div className="flex shrink-0 flex-col gap-2 max-md:w-[calc(100%-28px)] max-md:snap-start md:w-72">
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
      <ColumnDots scroller={scroller} count={board.columns.length} />
      {(() => {
        const card = board.tasks.find((task) => task.id === moveFor);
        return card === undefined || !write ? null : (
          <MoveDialog
            card={card}
            columns={board.columns}
            onClose={closeMove}
            onMove={(choice) => moveByChoice(card.id, choice)}
            onTransfer={() => {
              setMoveFor(null);
              setTransferFor(card.id);
            }}
          />
        );
      })()}
      {(() => {
        const card = board.tasks.find((task) => task.id === transferFor);
        return card === undefined || !write ? null : (
          <TransferDialog
            key={card.id}
            task={card}
            save={(send) => inQueue(card.id, send)}
            onClose={closeTransfer}
            onDone={(name) => {
              focusAfter.current = heir(board, card.id);
              toast({ message: t("transferred", { key: card.key, board: name }) });
            }}
          />
        );
      })()}
    </div>
  );
}
