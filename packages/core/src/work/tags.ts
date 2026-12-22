// Escritura de un tag con su nombre único por workspace (sin distinguir mayúsculas): un nombre ya
// usado, también por otra transacción a la vez, es un conflicto y no un error interno. Las
// escrituras de tags de un workspace hacen turno: dos renombrados cruzados (A→B y B→A) se
// esperarían en círculo en el índice único y Postgres abortaría uno con 40P01.
import { sql } from "drizzle-orm";
import type { Tx } from "../db/client";
import { uniqueViolation } from "../db/pg-errors";
import { Conflict } from "../errors";

export async function withUniqueTagName<T>(
  tx: Tx,
  workspaceId: string,
  write: (tx: Tx) => Promise<T>,
): Promise<T> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`foco.tags:${workspaceId}`}))`);
  try {
    return await tx.transaction(write);
  } catch (error) {
    if (uniqueViolation(error) === "tags_workspace_name_unique") throw new Conflict("tag_exists");
    throw error;
  }
}
