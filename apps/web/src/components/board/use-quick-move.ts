"use client";

// «Mover a» fuera del tablero (la lista y Mis tareas): qué tarea lo tiene abierto, la llamada al
// servidor, sus avisos y el foco. Aquí no hay columnas que pintar: se relee al terminar.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiError } from "../api/errors";
import { useTRPC } from "../api/trpc";
import { useToasts } from "../ui/toast";
import type { MoveChoice } from "./move-dialog";

const PREFIX = "mover-";

/** Id del botón «Mover a» de una tarea: al cerrar el diálogo, el foco vuelve a él. */
export const moveButtonId = (taskId: string) => PREFIX + taskId;

export function useQuickMove(
  /** Lo que se está mostrando: al cambiar se comprueba si la tarea movida se ha ido con el foco. */
  shown: unknown,
  /** Control que recibe el foco si no queda ninguna tarea. */
  fallbackId: string,
) {
  const t = useTranslations("board");
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast, announce } = useToasts();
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

  // Si la tarea movida deja de mostrarse, el foco pasa a la siguiente que quede.
  const moved = useRef<{ id: string; next: string[] } | null>(null);
  const recoverFocus = useCallback(() => {
    if (moved.current === null || document.getElementById(moved.current.id) !== null) return;
    const { next } = moved.current;
    moved.current = null;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    for (const id of [...next, fallbackId]) {
      const control = document.getElementById(id);
      control?.focus();
      // Uno oculto (en un grupo plegado) no lo recibe: se prueba el siguiente.
      if (control !== null && document.activeElement === control) return;
    }
  }, [fallbackId]);
  useEffect(recoverFocus, [recoverFocus, shown]);

  async function move(
    task: { id: string; key: string },
    columns: readonly { id: string; name: string }[],
    choice: MoveChoice,
  ) {
    const { key } = task;
    const id = moveButtonId(task.id);
    const buttons = [...document.querySelectorAll(`[id^="${PREFIX}"]`)].map((button) => button.id);
    const at = buttons.indexOf(id);
    moved.current = {
      id,
      next: [...buttons.slice(at + 1), ...buttons.slice(0, Math.max(at, 0)).reverse()],
    };
    try {
      await moveTask.mutateAsync({
        taskId: task.id,
        columnId: choice.columnId,
        ...(choice.position === "top" ? { afterTaskId: null } : {}),
      });
      const column = columns.find((other) => other.id === choice.columnId);
      announce(t("movedShort", { key, column: column?.name ?? "" }));
    } catch (caught) {
      const gone = apiError(caught).code === "NOT_FOUND";
      toast(
        gone
          ? { message: t("moveGone", { key }) }
          : {
              message: t("moveNotDone", { key }),
              action: { label: t("retry"), run: () => void move(task, columns, choice) },
            },
      );
    } finally {
      await queryClient.invalidateQueries(trpc.tasks.pathFilter());
    }
  }

  return { moveFor, openMove: setMoveFor, closeMove, move, recoverFocus };
}
