// Parámetros que se repiten en las tools. Los límites solo paran lo desmedido: si un texto vale lo
// decide la API.
import { z } from "zod";

/** Un nombre, `proyecto/tablero`, una clave o un id. */
export const ref = (what: string) => z.string().trim().min(1).max(1_000).describe(what);
export const refs = (what: string) => z.array(ref(what)).max(50).default([]).describe(what);
export const text = (what: string) => z.string().max(20_000).describe(what);

export const workspace = z
  .string()
  .max(20)
  .optional()
  .describe("Clave del workspace, como FOC. Sin ella, el activo.");
export const task = ref("Clave de la tarea, como FOC-42, o su id.");
