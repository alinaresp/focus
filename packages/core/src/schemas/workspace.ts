// Esquemas de entrada de workspaces: los usan los casos de uso, el router y el CLI (ESTANDARES §4).
import { z } from "zod";
import { hasControlOrDirection } from "./text";

export const WORKSPACE_NAME_MAX = 80;

/** Nombre visible: una línea, sin controles ni marcas de dirección, de 1 a 80 caracteres. */
export const workspaceName = z
  .string()
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .refine((value) => value !== "", { message: "vacío" })
  .refine((value) => [...value].length <= WORKSPACE_NAME_MAX, {
    message: `hasta ${WORKSPACE_NAME_MAX} caracteres`,
  })
  .refine((value) => !hasControlOrDirection(value), {
    message: "sin caracteres de control",
  })
  .refine((value) => value.isWellFormed(), { message: "texto mal formado" });

/** Clave del workspace: 2 a 5 letras A-Z; prefija las claves de sus tareas (PRD §6.2). */
export const workspaceKey = z
  .string()
  .transform((value) => value.trim().toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{2,5}$/, "2 a 5 letras sin acentos"));

/** Formulario de /w/nuevo (FLUJO §2); el caso de uso vuelve a validar cada campo. */
export const newWorkspaceInput = z.object({ name: workspaceName, key: workspaceKey });
export type NewWorkspaceInput = z.output<typeof newWorkspaceInput>;
