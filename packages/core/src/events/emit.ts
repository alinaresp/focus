// Inserta un evento de dominio en la transacción del caso de uso (TRD §7). El trigger de `events`
// lo copia a `event_outbox` y hace `pg_notify` con su `seq`, que Postgres entrega tras el commit.
import { z } from "zod";
import type { Tx } from "../db/client";
import { events } from "../db/schema/events";
import {
  actorClient,
  eventPayloads,
  isAccountScoped,
  type EventPayload,
  type EventType,
} from "./catalog";

export interface EventActor {
  /** `null` solo para `system` y `automation`. */
  userId: string | null;
  client: z.infer<typeof actorClient>;
  tokenId?: string;
  /** Etiqueta del cliente, por ejemplo el nombre del cliente MCP; hasta 40 caracteres. */
  clientLabel?: string;
}

export interface NewEvent<T extends EventType> {
  type: T;
  /** `null` solo en los eventos de ámbito de cuenta (`pomodoro.*` y `workspace.deleted`). */
  workspaceId: string | null;
  projectId?: string;
  boardId?: string;
  taskId?: string;
  actor: EventActor;
  payload: EventPayload<T>;
}

export interface EmittedEvent {
  id: string;
  seq: number;
}

const actorSchema = z
  .strictObject({
    userId: z.uuid().nullable(),
    client: actorClient,
    tokenId: z.uuid().optional(),
    // Puntos de código, como `char_length` en Postgres.
    clientLabel: z
      .string()
      .refine((label) => [...label].length <= 40, "hasta 40 caracteres")
      .optional(),
  })
  .refine((a) => a.userId !== null || a.client === "system" || a.client === "automation", {
    message: "solo system y automation actúan sin cuenta",
  });

function rowOf<T extends EventType>(event: NewEvent<T>) {
  const payload = eventPayloads[event.type].parse(event.payload);
  const actor = actorSchema.parse(event.actor);
  if (event.workspaceId === null && !isAccountScoped(event.type)) {
    throw new Error(`el evento ${event.type} necesita workspace`);
  }
  if (event.type === "workspace.deleted" && event.workspaceId !== null) {
    throw new Error("workspace.deleted va sin workspace: debe sobrevivir a la cascada");
  }
  return {
    type: event.type,
    workspaceId: event.workspaceId,
    projectId: event.projectId,
    boardId: event.boardId,
    taskId: event.taskId,
    actorId: actor.userId,
    actorClient: actor.client,
    tokenId: actor.tokenId,
    clientLabel: actor.clientLabel,
    payload,
  };
}

export async function emit<T extends EventType>(tx: Tx, event: NewEvent<T>): Promise<EmittedEvent> {
  const [row] = await emitAll(tx, [event]);
  if (row === undefined) throw new Error("el evento no se insertó");
  return row;
}

/** Por `INSERT`: con sus diez datos por evento, lejos del tope de 65.535 parámetros. */
const BATCH = 1000;

/** Varios eventos en el orden dado, en lotes: un cambio que afecta a miles de tareas no hace una
 * consulta por cada una. */
export async function emitAll<T extends EventType>(
  tx: Tx,
  list: readonly NewEvent<T>[],
): Promise<EmittedEvent[]> {
  const rows = list.map(rowOf);
  const emitted: EmittedEvent[] = [];
  for (let i = 0; i < rows.length; i += BATCH) {
    emitted.push(
      ...(await tx
        .insert(events)
        .values(rows.slice(i, i + BATCH))
        .returning({ id: events.id, seq: events.seq })),
    );
  }
  return emitted;
}
