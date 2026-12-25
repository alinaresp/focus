// Workspace activo de una sesión (TRD §9, D38). No es un caso de uso de dominio: solo cambia la
// sesión y no emite eventos. El cambio es una sola sentencia condicionada a la membresía (que se
// bloquea con FOR SHARE, así que quitarla espera o gana antes; y antes que ella el workspace, en el
// orden de quien lo borra, para no esperarse en círculo) y, si se pide, al activo que se
// vio: nunca deja la sesión sin activo por un fallo ni pisa el cambio de otra pestaña. La API lee
// siempre el activo de aquí, no de la cookie cacheada.
import { sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client";
import { Conflict, NotFound } from "../errors";
import { uuidOrNull } from "../schemas/id";

type Executor = Db | Tx;

function rowsOf<T>(result: unknown): T[] {
  // node-postgres y PGlite devuelven `rows`; el tipo genérico de Drizzle no lo sabe.
  return (result as { rows: T[] }).rows;
}

/** El activo de la sesión tal como está en la base (`null` si no tiene, o la sesión no existe). */
export async function activeWorkspaceOf(db: Executor, sessionId: string): Promise<string | null> {
  const id = uuidOrNull(sessionId);
  if (id === null) return null;
  const [row] = rowsOf<{ active: string | null }>(
    await db.execute(sql`SELECT active_organization_id AS active FROM session WHERE id = ${id}`),
  );
  return row?.active ?? null;
}

/**
 * Fija el activo de la sesión `sessionId` de `userId`: `workspaceId` (si es miembro) o `null`.
 * Con `expected`, solo si el activo sigue siendo ese (`null` incluido); si no, `Conflict`.
 */
export async function setActiveWorkspace(
  db: Executor,
  input: {
    sessionId: string;
    userId: string;
    workspaceId: string | null;
    expected?: string | null;
  },
): Promise<{ activeWorkspaceId: string | null }> {
  const sessionId = uuidOrNull(input.sessionId);
  const userId = uuidOrNull(input.userId);
  const workspaceId = input.workspaceId === null ? null : uuidOrNull(input.workspaceId);
  if (
    sessionId === null ||
    userId === null ||
    (input.workspaceId !== null && workspaceId === null)
  ) {
    throw new NotFound("workspace");
  }
  const hasExpected = input.expected !== undefined;
  const expected = input.expected ?? null;
  if (hasExpected && expected !== null && uuidOrNull(expected) === null) {
    throw new Conflict("active_changed");
  }
  const updated = rowsOf<{ active: string | null }>(
    await db.execute(sql`
      WITH workspace AS (
        SELECT id FROM organization WHERE id = ${workspaceId}::uuid FOR KEY SHARE
      ), membership AS (
        SELECT 1 FROM workspace JOIN member ON member.organization_id = workspace.id
        WHERE member.user_id = ${userId}::uuid
        FOR SHARE OF member
      )
      UPDATE session SET active_organization_id = ${workspaceId}::uuid
      WHERE id = ${sessionId}::uuid AND user_id = ${userId}::uuid
        AND (${workspaceId}::uuid IS NULL OR EXISTS (SELECT 1 FROM membership))
        AND (NOT ${hasExpected} OR active_organization_id IS NOT DISTINCT FROM ${expected}::uuid)
      RETURNING active_organization_id AS active`),
  );
  if (updated.length > 0) return { activeWorkspaceId: updated[0]!.active };
  // No se escribió nada: se dice por qué, sin distinguir una sesión ajena de un workspace ajeno.
  const [current] = rowsOf<{ active: string | null; member: boolean }>(
    await db.execute(sql`
      SELECT s.active_organization_id AS active,
        EXISTS (SELECT 1 FROM member
                WHERE organization_id = ${workspaceId}::uuid AND user_id = ${userId}::uuid) AS member
      FROM session s WHERE s.id = ${sessionId}::uuid AND s.user_id = ${userId}::uuid`),
  );
  if (current === undefined || (workspaceId !== null && !current.member)) {
    throw new NotFound("workspace");
  }
  throw new Conflict("active_changed");
}
