"use client";

// Enviar a la papelera y su «Deshacer» (FLUJO §11), igual en el tablero, la lista y la tarea. No
// pregunta antes: se deshace desde el toast o abriendo la tarea.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { useTRPC } from "../api/trpc";
import { reasonOf } from "../task/use-task";
import { focusSoon } from "../ui/focus-soon";
import { useToasts } from "../ui/toast";

interface TaskRef {
  id: string;
  key: string;
}

export function useTrash() {
  const t = useTranslations("board");
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast, announce } = useToasts();
  const { mutateAsync: send } = useMutation(trpc.tasks.trash.mutationOptions());
  const { mutateAsync: restore } = useMutation(trpc.tasks.restore.mutationOptions());

  /** El toast con «Deshacer», que deshace este envío (`trashedAt`) y no otro posterior; sin él, otra
   * persona ya la había enviado y no hay nada propio que deshacer. Al restaurarla, el foco va a
   * `focusId`. */
  const trashed = useCallback(
    (task: TaskRef, trashedAt: string | null, focusId: string) => {
      if (trashedAt === null) {
        toast({ message: t("alreadyTrashed", { key: task.key }) });
        return;
      }
      const undo = async () => {
        try {
          await restore({ taskId: task.id, trashedAt });
          announce(t("restored", { key: task.key }));
        } catch (error) {
          // Con una razón de `core`, repetir lo mismo no sirve.
          const again = reasonOf(error) === "failed";
          toast({
            message: t("restoreFailed", { key: task.key }),
            ...(again ? { action: { label: t("retry"), run: () => void undo() } } : {}),
          });
        }
        await queryClient.invalidateQueries(trpc.tasks.pathFilter());
        focusSoon(focusId);
      };
      toast({
        message: t("trashed", { key: task.key }),
        action: { label: t("undo"), run: () => void undo() },
      });
    },
    [announce, queryClient, restore, t, toast, trpc],
  );
  const failed = useCallback(
    (task: TaskRef, retry: () => void) =>
      toast({
        message: t("trashFailed", { key: task.key }),
        action: { label: t("retry"), run: retry },
      }),
    [t, toast],
  );
  return { send, trashed, failed };
}
