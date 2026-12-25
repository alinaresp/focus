// Parámetros que se repiten en las tools. Los límites solo paran lo desmedido: si un texto vale lo
// decide la API.
import {
  CHECKLIST_ITEM_MAX,
  GRAPHEME_MAX_UNITS,
  TASK_DESCRIPTION_MAX,
} from "@foco/core/task-forms";
import { z } from "zod";

/** Un nombre, `proyecto/tablero`, una clave o un id. */
export const ref = (what: string) => z.string().trim().min(1).max(1_000).describe(what);
export const refs = (what: string) => z.array(ref(what)).max(50).default([]).describe(what);
/** Una línea: la más larga es la de un ítem, que aún puede llegar sin normalizar. */
export const text = (what: string) =>
  z
    .string()
    .max(CHECKLIST_ITEM_MAX * GRAPHEME_MAX_UNITS * 2)
    .describe(what);
/** Lo mismo que admite la API: lo que se lee se puede devolver para comprobar que nadie lo ha tocado. */
export const description = z.string().max(TASK_DESCRIPTION_MAX * GRAPHEME_MAX_UNITS);

export const workspace = z
  .string()
  .max(20)
  .optional()
  .describe("Clave del workspace, como FOC. Sin ella, el activo.");
export const task = ref("Clave de la tarea, como FOC-42, o su id.");
