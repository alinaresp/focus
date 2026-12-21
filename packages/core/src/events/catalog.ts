// Catálogo de eventos de dominio (TRD §7). Cada tipo tiene el esquema Zod de su payload: `emit`
// valida antes de insertar y el worker vuelve a validar al leer del outbox. Cada tarea que crea un
// caso de uso de escritura añade aquí sus tipos.
import { z } from "zod";

export const ACTOR_CLIENTS = ["web", "cli", "mcp", "system", "automation"] as const;
export const actorClient = z.enum(ACTOR_CLIENTS);
export type ActorClient = z.infer<typeof actorClient>;

const uuid = z.uuid();

const workspaceKeyValue = z.string().regex(/^[A-Z]{2,5}$/);

export const eventPayloads = {
  "workspace.created": z.strictObject({ key: workspaceKeyValue, name: z.string().min(1) }),
  "workspace.renamed": z.strictObject({ name: z.string().min(1) }),
  /** El owner anterior pasa a admin y el admin elegido, a owner (PRD §6.3, DP-11). */
  "workspace.ownership_transferred": z.strictObject({ fromUserId: uuid, toUserId: uuid }),
  /** Único evento con `workspace_id` nulo fuera de `pomodoro.*`: sobrevive al borrado en cascada. */
  "workspace.deleted": z.strictObject({
    workspaceId: uuid,
    key: workspaceKeyValue,
    memberIds: z.array(uuid),
  }),
} as const satisfies Record<string, z.ZodType>;

export type EventType = keyof typeof eventPayloads;
export type EventPayload<T extends EventType> = z.infer<(typeof eventPayloads)[T]>;

/** Tipos de ámbito de cuenta: los únicos que admiten `workspace_id` nulo (TRD §5). */
export function isAccountScoped(type: string): boolean {
  return type === "workspace.deleted" || type.startsWith("pomodoro.");
}
