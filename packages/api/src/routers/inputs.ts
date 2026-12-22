// Esquemas de entrada de la API: forma y límites de tamaño (ESTANDARES §2). Las reglas (qué es un
// email válido para invitar, qué roles existen) las aplica `core`; un id mal formado llega a `core`,
// que responde 404 como a uno que no existe.
import { taskPriority } from "@foco/core";
import { z } from "zod";

export const id = z.string().max(64);
export const workspaceRef = z.strictObject({ workspaceId: id });
export const shortText = z.string().max(200);
export const keyText = z.string().max(10);

/** Una línea de texto de usuario (título, nombre de checklist o ítem): el tope de tamaño es holgado
 * a propósito, porque `core` la cuenta en grafemas (adv.unicode.titles) y responde con su razón. */
export const lineInput = z.string().max(64_000);
/** Descripción Markdown: hasta 20 000 grafemas de hasta 32 unidades cada uno (`core`). */
export const markdownInput = z.string().max(640_000);
const dateInput = z.string().max(10);
const timeInput = z.string().max(5);

/** Campos de una tarea al crearla o editarla; `null` borra el valor. Los valida `core`. */
export const taskFieldsInput = z.strictObject({
  descriptionMd: markdownInput.optional(),
  priority: taskPriority.optional(),
  startDate: dateInput.nullable().optional(),
  startTime: timeInput.nullable().optional(),
  dueDate: dateInput.nullable().optional(),
  dueTime: timeInput.nullable().optional(),
  estimateMinutes: z.number().nullable().optional(),
});

type Defined<T> = { [K in keyof T]: Exclude<T[K], undefined> };

/** Sin las claves que vienen como `undefined`: Zod las deja así en los campos opcionales, y los
 * casos de uso, con `exactOptionalPropertyTypes`, distinguen «sin indicar» de «indicado». */
export function given<T extends object>(value: T): Defined<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Defined<T>;
}
