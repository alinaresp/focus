"use client";

// Cola de envíos de una pantalla: cada cambio sale cuando el anterior ha terminado, así un movimiento
// pendiente llega antes de que su tarea se vaya a la papelera o a otro tablero.
import { useCallback, useRef } from "react";
import { reasonOf, type Send, sendInTurn } from "../task/use-task";

/** Como `Save`, para una tarea concreta. */
export type SendQueue = (taskId: string, send: Send) => Promise<string | null>;

export function useSendQueue(): SendQueue {
  const last = useRef<Promise<unknown>>(Promise.resolve());
  return useCallback((taskId, send) => {
    const job = last.current.then(async () => {
      try {
        await sendInTurn(taskId, send);
        return null;
      } catch (error) {
        return reasonOf(error);
      }
    });
    last.current = job;
    return job;
  }, []);
}
