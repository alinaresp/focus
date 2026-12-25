"use client";

// Texto de cada razón por la que no se guarda un cambio de la tarea. Una razón que no se conoce es
// el fallo genérico.
import { useTranslations } from "next-intl";
import { useCallback } from "react";

const KNOWN = [
  "gone",
  "description_changed",
  "project_archived",
  "task_trashed",
  "start_after_due",
  "too_many",
  "too_many_checklists",
  "too_many_items",
  "checklist_grew",
  "tag_exists",
  "parent_trashed",
] as const;

/** `invalid`: el texto del formulario para un dato que no vale (`*_invalid`). */
export function useProblemText(): (reason: string, invalid?: string) => string {
  const t = useTranslations("task.problem");
  return useCallback(
    (reason, invalid) => {
      const known = KNOWN.find((name) => name === reason);
      if (known !== undefined) return t(known);
      return invalid !== undefined && reason.endsWith("_invalid") ? invalid : t("failed");
    },
    [t],
  );
}
