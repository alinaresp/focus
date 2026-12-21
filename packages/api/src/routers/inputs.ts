// Esquemas de entrada de la API: forma y límites de tamaño (ESTANDARES §2). Las reglas (qué es un
// email válido para invitar, qué roles existen) las aplica `core`; un id mal formado llega a `core`,
// que responde 404 como a uno que no existe.
import { z } from "zod";

export const id = z.string().max(64);
export const workspaceRef = z.strictObject({ workspaceId: id });
export const shortText = z.string().max(200);
export const keyText = z.string().max(10);
