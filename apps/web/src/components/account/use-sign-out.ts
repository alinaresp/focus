"use client";

// Cerrar la sesión de este navegador. Al terminar se sale con una carga entera (`next`), no con una
// navegación: nada de lo que había en memoria pasa a quien entre después.
import { useState } from "react";
import { authPost } from "./auth-api";

export function useSignOut(next: () => void) {
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");
  async function signOut() {
    if (state === "pending") return;
    setState("pending");
    // Cerrar una sesión que ya no vale también contesta 200.
    const result = await authPost("/sign-out", {});
    if (result.status === 200) next();
    else setState("failed");
  }
  return { state, signOut };
}

export const toSignIn = () => window.location.assign("/entrar");
