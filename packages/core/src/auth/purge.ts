// Sesiones caducadas y verificaciones vencidas (enlaces de recuperación): ya no valen para nada, y
// Better Auth solo borra las que alguien vuelve a presentar. Las borra el worker cada hora (TRD §9).
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";

/** Por sentencia: un borrado atrasado no bloquea todas sus filas de una vez. */
const BATCH = 1_000;

async function purge(db: Db, table: "session" | "verification", batch: number): Promise<number> {
  const name = sql.identifier(table);
  for (let total = 0; ;) {
    // `SKIP LOCKED`: la que alguien esté usando queda para la siguiente pasada.
    const result = await db.execute(sql`
      WITH gone AS (
        DELETE FROM ${name} WHERE id IN (
          SELECT id FROM ${name} WHERE expires_at <= now() LIMIT ${batch} FOR UPDATE SKIP LOCKED
        ) RETURNING 1
      )
      SELECT count(*)::int AS n FROM gone`);
    // node-postgres y PGlite devuelven `rows`; el tipo genérico de Drizzle no lo sabe.
    const { n } = (result as unknown as { rows: [{ n: number }] }).rows[0];
    total += n;
    if (n < batch) return total;
  }
}

export async function purgeExpiredCredentials(
  db: Db,
  options: { batch?: number } = {},
): Promise<{ sessions: number; verifications: number }> {
  const batch = options.batch ?? BATCH;
  return {
    sessions: await purge(db, "session", batch),
    verifications: await purge(db, "verification", batch),
  };
}
