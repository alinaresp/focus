// Prueba del camino feliz de un caso de uso de escritura (ESTANDARES §1.2): lo ejecuta y comprueba
// que tras el commit existen sus eventos, de los tipos esperados, en `events` y en `event_outbox`.
// registry.test.ts exige que el test de cada caso de uso de escritura lo use.
import { expect } from "bun:test";
import { gt, inArray, sql } from "drizzle-orm";
import { eventOutbox, events } from "../src/db/schema/events";
import type { EventType } from "../src/events/catalog";
import type { UseCase } from "../src/usecases/define";
import type { TestDb } from "./db";
import type { World } from "./fixtures/world";

export async function expectEmits<I, O>(
  db: TestDb,
  operation: UseCase<I, O>,
  input: I,
  types: readonly EventType[],
): Promise<O> {
  expect(types.length).toBeGreaterThan(0);
  const [before] = await db
    .select({ seq: sql<number>`coalesce(max(${events.seq}), 0)::int` })
    .from(events);
  const result = await operation(db, input);
  const emitted = await db
    .select({ id: events.id, type: events.type })
    .from(events)
    .where(gt(events.seq, before?.seq ?? 0))
    .orderBy(events.seq);
  expect(emitted.map((e) => e.type)).toEqual([...types]);
  const queued = await db
    .select()
    .from(eventOutbox)
    .where(
      inArray(
        eventOutbox.eventId,
        emitted.map((e) => e.id),
      ),
    );
  expect(queued).toHaveLength(emitted.length);
  return result;
}

/** Camino feliz de un caso de uso de escritura, en `<verbo>.example.ts` junto a él: registry.test.ts
 * lo ejecuta sobre un mundo nuevo y exige sus eventos con `expectEmits`. */
export interface UseCaseExample<I> {
  input: (world: World) => I;
  emits: readonly EventType[];
}
