// events.process: el manejador del job `event.process` (TRD §7, punto 4), que el consumidor del
// outbox encola una vez por evento. Relee el evento confirmado y valida su payload. En F0 no tiene
// efectos: los avisos llegan en F3 (notificaciones) y las automatizaciones en F4-T06, ambos aquí.
// Un evento que ya no existe (o no valida) se devuelve como `skipped` para que el job termine sin
// reintentos inútiles.
import { eq } from "drizzle-orm";
import { events } from "../../db/schema/events";
import { eventPayloads, type EventType } from "../../events/catalog";
import { readUseCase } from "../define";

export type ProcessOutcome = "processed" | "skipped";

const isEventType = (type: string): type is EventType => Object.hasOwn(eventPayloads, type);

export const processEvent = readUseCase(
  "events.process",
  async (tx, input: { eventId: string }): Promise<ProcessOutcome> => {
    const [row] = await tx
      .select({ type: events.type, payload: events.payload })
      .from(events)
      .where(eq(events.id, input.eventId));
    if (row === undefined || !isEventType(row.type)) return "skipped";
    return eventPayloads[row.type].safeParse(row.payload).success ? "processed" : "skipped";
  },
);
