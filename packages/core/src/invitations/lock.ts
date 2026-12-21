// Candado por workspace y email del invitado: invitar, aceptar y quitar a alguien se ejecutan de uno
// en uno para la misma persona, así que ninguno decide con un estado que otro está cambiando (una
// invitación nueva para quien acaba de aceptar, una aceptación de quien están quitando).
import { sql } from "drizzle-orm";
import type { Tx } from "../db/client";

export async function lockInvitee(tx: Tx, workspaceId: string, email: string): Promise<void> {
  const key = `foco.invitation:${workspaceId}:${email.toLowerCase()}`;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`);
}
