"use client";

// Estado de la tarea abierta: la carga del servidor sobre TanStack Query y sus cambios en cola, uno
// tras otro. `change` pinta el resultado al instante, encima de lo confirmado y sin mezclarse con
// ello: si el servidor lo rechaza, se quita y la razón queda en `problem`, y ningún cambio posterior
// parte de algo rechazado. `save` espera la respuesta y la devuelve al formulario, que conserva lo
// escrito. Al vaciarse la cola se vuelve a pedir todo lo de `tasks` (también el tablero de detrás).
import type { TaskDetail } from "@foco/core";
import { boardChannel, taskChannel } from "@foco/core/realtime-protocol";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { apiError } from "../api/errors";
import { useTRPC } from "../api/trpc";
import { useServerData } from "../api/use-server-data";
import { holdRefresh } from "../realtime/refresh";
import { useLiveTasks } from "../realtime/use-live";

type Patch = (current: TaskDetail) => TaskDetail;
/** Envía un cambio. */
export type Send = () => Promise<unknown>;
/** `null` si se guardó; si no, la razón de `core`, `gone` (ya no existe para quien mira) o `failed`. */
export type Save = (send: Send) => Promise<string | null>;
/** `patch` se aplica más de una vez (pintado y, al confirmarse, en la caché): ha de ser idempotente. */
export type Change = (patch: Patch, send: Send) => void;

/** Una cola por tarea, fuera del componente: cerrar y reabrir el panel no adelanta un cambio a otro
 * que aún viaja. Se olvida al vaciarse. */
interface Queue {
  last: Promise<unknown>;
  pending: number;
}
const queues = new Map<string, Queue>();

function queueOf(taskId: string): Queue {
  const known = queues.get(taskId);
  if (known !== undefined) return known;
  const created = { last: Promise.resolve(), pending: 0 };
  queues.set(taskId, created);
  return created;
}

/** Envía un cambio de una tarea desde fuera de ella (el tablero, la lista) en el mismo turno que los
 * de su panel: abrirla con un movimiento pendiente no deja que otro cambio lo adelante. */
export function sendInTurn<T>(taskId: string, send: () => Promise<T>): Promise<T> {
  const queue = queueOf(taskId);
  queue.pending += 1;
  // Ya está pintado: una relectura ajena espera a que llegue.
  const release = holdRefresh();
  const job = queue.last.then(send).finally(() => {
    release();
    queue.pending -= 1;
    if (queue.pending === 0) queues.delete(taskId);
  });
  queue.last = job.catch(() => undefined);
  return job;
}

/** La razón de `core` para un cambio rechazado, `gone` o `failed`. */
export function reasonOf(error: unknown): string {
  const { code, reason } = apiError(error);
  return reason ?? (code === "NOT_FOUND" ? "gone" : "failed");
}

export function useTask(initial: TaskDetail) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const options = trpc.tasks.get.queryOptions({ taskId: initial.taskId });
  const { data, error } = useQuery({ ...options, initialData: initial });
  useServerData(options.queryKey, initial);
  const { place } = data ?? initial;
  useLiveTasks([
    taskChannel(initial.taskId),
    // Sus subtareas cambian por el tablero en el que está ahora.
    ...(place === null ? [] : [boardChannel(place.board.boardId)]),
  ]);

  /** Se queda hasta que se lee («Entendido»): otro cambio no puede tapar que uno se rechazó. */
  const [problem, setProblem] = useState<string | null>(null);
  /** Cambios pintados y aún no leídos del servidor, en orden. */
  const [painted, setPainted] = useState<readonly Patch[]>([]);
  const key = options.queryKey;
  const all = trpc.tasks.pathFilter();

  function enqueue(send: Send, patch?: Patch): Promise<string | null> {
    const queue = queueOf(initial.taskId);
    queue.pending += 1;
    const job = queue.last.then(async () => {
      let reason: string | null = null;
      try {
        // Una lectura anterior que llegara ahora pisaría lo que se confirme.
        await queryClient.cancelQueries({ queryKey: key });
        await send();
        if (patch !== undefined) {
          queryClient.setQueryData<TaskDetail>(key, (now) =>
            now === undefined ? now : patch(now),
          );
        }
      } catch (caught) {
        reason = reasonOf(caught);
      }
      return reason;
    });
    queue.last = job;
    return job;
  }

  /** Con la cola vacía se relee; lo pintado que ya está confirmado deja de hacer falta. */
  async function settle() {
    const queue = queueOf(initial.taskId);
    queue.pending -= 1;
    if (queue.pending > 0) return;
    await queryClient.invalidateQueries(all);
    if (queue.pending > 0) return;
    queues.delete(initial.taskId);
    setPainted([]);
  }

  const save: Save = async (send) => {
    const reason = await enqueue(send);
    await settle();
    return reason;
  };

  const change: Change = (patch, send) => {
    setPainted((current) => [...current, patch]);
    void enqueue(send, patch).then((reason) => {
      if (reason !== null) {
        setPainted((current) => current.filter((other) => other !== patch));
        setProblem(reason);
      }
      return settle();
    });
  };

  const clearProblem = useCallback(() => setProblem(null), []);
  return {
    task: painted.reduce((current, patch) => patch(current), data ?? initial),
    /** Dejó de existir para quien mira (perdió el acceso o se borró). */
    gone: error !== null && apiError(error).code === "NOT_FOUND",
    problem,
    clearProblem,
    report: setProblem,
    save,
    change,
  };
}
