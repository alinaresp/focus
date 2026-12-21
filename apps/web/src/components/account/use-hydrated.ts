"use client";

// ¿Ya hidrató React? Antes, un formulario de credenciales no se puede enviar: el envío nativo
// mandaría los campos sin pasar por su manejador.
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
