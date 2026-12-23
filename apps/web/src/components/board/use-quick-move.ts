"use client";

// «Mover a», transferir y enviar a la papelera fuera del tablero (la lista y Mis tareas): qué tarea
// los tiene abiertos, la llamada al servidor, sus avisos y el foco. Aquí no hay columnas que pintar: se relee al terminar.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTRPC } from "../api/trpc";
import { focusAfterClose } from "../ui/focus-soon";
import { useToasts } from "../ui/toast";
import type { MoveChoice } from "./move-dialog";
import { useSendQueue } from "./send-queue";
import { useTrash } from "./use-trash";

const PREFIX = "mover-";

/** Id del botón «Mover a» de una tarea: al cerrar el diálogo, el foco vuelve a él. */
export const moveButtonId = (taskId: string) => PREFIX + taskId;

export function useQuickMove(
  /** Lo que se está mostrando: al cambiar se comprueba si la tarea movida se ha ido con el foco. */
  shown: unknown,
  /** Controles que reciben el foco, por orden, si no queda ninguna tarea. Lista constante. */
  fallbackIds: readonly string[],
) {
  const t = useTranslations("board");
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast, announce } = useToasts();
  const moveTask = useMutation(trpc.tasks.move.mutationOptions());
  const [moveFor, setMoveFor] = useState<string | null>(null);
  const [transferFor, setTransferFor] = useState<string | null>(null);
  const save = useSendQueue();
  const { send: sendToTrash, trashed, failed } = useTrash();
  const closeMove = useCallback(() => {
    setTransferFor(null);
    setMoveFor((taskId) => {
      if (taskId !== null) {
        focusAfterClose(moveButtonId(taskId));
      }
      return null;
    });
  }, []);

  // Si la tarea movida deja de mostrarse, el foco pasa a la siguiente que quede.
  const moved = useRef<{ id: string; next: string[] } | null>(null);
  const recoverFocus = useCallback(() => {
    if (moved.current === null || document.getElementById(moved.current.id) !== null) return;
    const { next } = moved.current;
    moved.current = null;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    for (const id of [...next, ...fallbackIds]) {
      const control = document.getElementById(id);
      control?.focus();
      // Uno oculto (en un grupo plegado) no lo recibe: se prueba el siguiente.
      if (control !== null && document.activeElement === control) return;
    }
  }, [fallbackIds]);
  useEffect(recoverFocus, [recoverFocus, shown]);

  /** Recuerda qué tareas seguían a esta, por si deja de mostrarse. */
  function leaving(taskId: string) {
    const id = moveButtonId(taskId);
    const buttons = [...document.querySelectorAll(`[id^="${PREFIX}"]`)].map((button) => button.id);
    const at = buttons.indexOf(id);
    moved.current = {
      id,
      next: [...buttons.slice(at + 1), ...buttons.slice(0, Math.max(at, 0)).reverse()],
    };
  }

  function transferred(task: { id: string; key: string }, boardName: string) {
    leaving(task.id);
    toast({ message: t("transferred", { key: task.key, board: boardName }) });
  }

  const trash = useCallback(
    async (task: { id: string; key: string }) => {
      leaving(task.id);
      let trashedAt: string | null = null;
      const reason = await save(task.id, async () => {
        ({ trashedAt } = await sendToTrash({ taskId: task.id }));
      });
      if (reason === null) trashed(task, trashedAt, moveButtonId(task.id));
      else failed(task, () => void trashAgain.current(task));
      await queryClient.invalidateQueries(trpc.tasks.pathFilter());
    },
    [failed, queryClient, save, sendToTrash, trashed, trpc],
  );
  const trashAgain = useRef(trash);
  useEffect(() => {
    trashAgain.current = trash;
  }, [trash]);

  async function move(
    task: { id: string; key: string },
    columns: readonly { id: string; name: string }[],
    choice: MoveChoice,
  ) {
    const { key } = task;
    leaving(task.id);
    const reason = await save(task.id, () =>
      moveTask.mutateAsync({
        taskId: task.id,
        columnId: choice.columnId,
        ...(choice.position === "top" ? { afterTaskId: null } : {}),
      }),
    );
    if (reason === null) {
      const column = columns.find((other) => other.id === choice.columnId);
      announce(t("movedShort", { key, column: column?.name ?? "" }));
    } else {
      toast(
        reason === "gone"
          ? { message: t("moveGone", { key }) }
          : {
              message: t("moveNotDone", { key }),
              action: { label: t("retry"), run: () => void move(task, columns, choice) },
            },
      );
    }
    await queryClient.invalidateQueries(trpc.tasks.pathFilter());
  }

  return {
    moveFor,
    openMove: setMoveFor,
    /** Cierra «Mover a» o la transferencia, y devuelve el foco a la tarea. */
    closeMove,
    move,
    /** La tarea de `moveFor`, cuando de «Mover a» se ha pasado a transferirla. */
    transferring: transferFor !== null && transferFor === moveFor,
    openTransfer: () => setTransferFor(moveFor),
    transferred,
    /** Por dónde se envía la transferencia: tras lo que esté pendiente. */
    save,
    trash,
    recoverFocus,
  };
}
