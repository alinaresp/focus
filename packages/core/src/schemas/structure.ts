// Esquemas de entrada de la estructura (proyectos, carpetas, tableros y tags): los usan los casos de
// uso, el router y el CLI (ESTANDARES §4).
import { z } from "zod";
import { hasControlOrDirection } from "./text";

export const STRUCTURE_NAME_MAX = 80;
export const TAG_NAME_MAX = 40;

/** Nombre visible de una línea: espacios colapsados, sin controles ni marcas de dirección. */
const visibleName = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .refine((value) => value !== "", { message: "vacío" })
    .refine((value) => [...value].length <= max, { message: `hasta ${max} caracteres` })
    .refine((value) => !hasControlOrDirection(value), { message: "sin caracteres de control" })
    // Un surrogate suelto no cabe en `jsonb` (el evento lleva el nombre): Invalid, no error interno.
    .refine((value) => value.isWellFormed(), { message: "texto mal formado" });

/** Proyecto, carpeta o tablero: de 1 a 80 caracteres. */
export const structureName = visibleName(STRUCTURE_NAME_MAX);

/** Tag: de 1 a 40 caracteres. */
export const tagName = visibleName(TAG_NAME_MAX);
