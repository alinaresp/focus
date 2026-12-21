"use client";

// Disponibilidad del handle mientras se escribe (FLUJO §1): espera 400 ms sin cambios, consulta
// /api/auth/handle-available (TRD D36) y descarta respuestas de un valor anterior.
import { HANDLE_PATTERN } from "@foco/core/account-forms";
import { useEffect, useState } from "react";
import { authGet } from "./auth-api";

export type HandleAvailability = "idle" | "checking" | "available" | "taken";

const DEBOUNCE_MS = 400;

export function useHandleAvailability(handle: string): HandleAvailability {
  const [result, setResult] = useState<{ handle: string; state: HandleAvailability }>({
    handle: "",
    state: "idle",
  });
  const valid = HANDLE_PATTERN.test(handle);

  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const response = await authGet(
        `/handle-available?handle=${encodeURIComponent(handle)}`,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const available =
        response.status === 200 &&
        typeof response.data === "object" &&
        response.data !== null &&
        "available" in response.data
          ? (response.data as { available: unknown }).available
          : undefined;
      // Sin respuesta clara (límite, red) no se afirma nada: el alta lo comprobará igualmente.
      setResult({
        handle,
        state: available === true ? "available" : available === false ? "taken" : "idle",
      });
    }, DEBOUNCE_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [handle, valid]);

  if (!valid) return "idle";
  return result.handle === handle ? result.state : "checking";
}
