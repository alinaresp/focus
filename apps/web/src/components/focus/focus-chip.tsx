"use client";

// Chip «En foco · mm:ss» (DESIGN-SYSTEM §6) de la tarea de la sesión en curso de quien mira.
import type { FocusState } from "@foco/core";
import { Timer } from "lucide-react";
import { useTranslations } from "next-intl";
import { clockText } from "./clock";
import { useFocus, useRemaining } from "./focus-provider";

/** El estado si la sesión activa es un foco de esa tarea. */
export function useFocusOn(taskId: string): FocusState | null {
  const state = useFocus()?.state ?? null;
  const task = state?.session?.kind === "focus" ? state.session.task : null;
  return task !== null && task.visible && task.taskId === taskId ? state : null;
}

export function FocusChip({ state }: { state: FocusState }) {
  const t = useTranslations("focus");
  const left = useRemaining(state);
  if (left === null) return null;
  return (
    <span className="bg-focus-soft text-on-focus-soft inline-flex items-center gap-1 rounded-control px-2 py-1 text-xs font-semibold">
      <Timer aria-hidden="true" className="size-4" />
      {t(state.session?.status === "paused" ? "chipPaused" : "chip")}
      <span className="tabular-nums" data-user-content>
        {clockText(left)}
      </span>
    </span>
  );
}
