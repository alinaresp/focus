// Lecturas directas para tests de otros paquetes (la API), que no dependen de Drizzle: el último
// evento, los tipos emitidos desde un punto y la fila de una tarea.
import { eq, gt, sql } from "drizzle-orm";
import { events } from "../src/db/schema/events";
import { tasks } from "../src/db/schema/work";
import type { Db } from "../src/db/client";

export async function lastEventSeq(db: Db): Promise<number> {
  const [row] = await db
    .select({ seq: sql<number>`coalesce(max(${events.seq}), 0)::int` })
    .from(events);
  return row?.seq ?? 0;
}

export async function eventTypesSince(db: Db, seq: number): Promise<string[]> {
  const rows = await db
    .select({ type: events.type })
    .from(events)
    .where(gt(events.seq, seq))
    .orderBy(events.seq);
  return rows.map((row) => row.type);
}

export async function taskRow(db: Db, id: string) {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, id));
  if (row === undefined) throw new Error(`no existe la tarea ${id}`);
  return row;
}
