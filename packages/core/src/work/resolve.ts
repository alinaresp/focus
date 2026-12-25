// Resolución de proyectos, carpetas y tableros desde la base (TRD §6): el workspace y el proyecto de
// cada recurso salen de sus filas, nunca de lo que manda el cliente. Un id mal formado o ajeno
// responde `NotFound`, igual que uno que no existe.
//
// Bloqueos, siempre en el orden workspace → proyecto → carpeta → tablero, para que dos operaciones
// no se esperen en círculo. Antes del proyecto se bloquea su workspace con `FOR KEY SHARE`: borrar el
// workspace (`FOR UPDATE`, y después la cascada) espera a quien escribe dentro, en vez de cruzarse
// con él.
// - `share`: quien crea algo dentro (una carpeta, un tablero, una tarea) impide que el contenedor se
//   archive o se borre hasta que confirme.
// - `no key update`: archivar, desarchivar o renombrar el proyecto; espera a quien crea dentro.
// - `update`: borrar una carpeta o un tablero; tras el bloqueo, comprueba que siga vacío.
// Las columnas de un tablero se gestionan con el tablero en `no key update` (work/columns.ts): un
// cambio de columnas a la vez, y espera a quien crea o mueve tareas en él (`share`).
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import type { Actor, ResolvedResource } from "../auth/can";
import { lockWorkspaceForWrite } from "../auth/resolve";
import type { Tx } from "../db/client";
import { boards, folders, projects } from "../db/schema/work";
import { NotFound } from "../errors";
import { uuidOrNull } from "../schemas/id";

export type LockMode = "share" | "no key update" | "update";

export type ResolvedProject = Extract<ResolvedResource, { kind: "project" }> & {
  archived: boolean;
};

export async function resolveProject(
  tx: Tx,
  projectId: string,
  lock?: LockMode,
): Promise<ResolvedProject> {
  const id = uuidOrNull(projectId);
  if (id === null) throw new NotFound("project");
  if (lock !== undefined) {
    const [owner] = await tx
      .select({ workspaceId: projects.workspaceId })
      .from(projects)
      .where(eq(projects.id, id));
    if (owner === undefined) throw new NotFound("project");
    await lockWorkspaceForWrite(tx, owner.workspaceId, "accept");
  }
  const query = tx
    .select({ id: projects.id, workspaceId: projects.workspaceId, archivedAt: projects.archivedAt })
    .from(projects)
    .where(eq(projects.id, id));
  const [row] = lock === undefined ? await query : await query.for(lock);
  if (row === undefined) throw new NotFound("project");
  return {
    kind: "project",
    workspaceId: row.workspaceId,
    projectId: row.id,
    archived: row.archivedAt !== null,
  };
}

/** Un token crea en el workspace que declara (PRD §5.5): lo de otro no existe para él, aunque su
 * cuenta sea miembro. */
export function requireDeclaredWorkspace(
  actor: Actor,
  project: ResolvedProject,
  missing: "project" | "board",
): void {
  if (
    actor.via === "token" &&
    actor.activeWorkspaceId !== null &&
    actor.activeWorkspaceId !== project.workspaceId
  ) {
    throw new NotFound(missing);
  }
}

/** Una carpeta de ese proyecto; la de otro proyecto no existe para él. */
export async function resolveFolderIn(
  tx: Tx,
  projectId: string,
  folderId: string,
  lock?: LockMode,
): Promise<string> {
  const id = uuidOrNull(folderId);
  if (id === null) throw new NotFound("folder");
  const query = tx
    .select({ id: folders.id })
    .from(folders)
    .where(and(eq(folders.id, id), eq(folders.projectId, projectId)));
  const [row] = lock === undefined ? await query : await query.for(lock);
  if (row === undefined) throw new NotFound("folder");
  return row.id;
}

export async function resolveFolder(
  tx: Tx,
  folderId: string,
): Promise<{ folderId: string; projectId: string }> {
  const id = uuidOrNull(folderId);
  if (id === null) throw new NotFound("folder");
  const [row] = await tx
    .select({ id: folders.id, projectId: folders.projectId })
    .from(folders)
    .where(eq(folders.id, id));
  if (row === undefined) throw new NotFound("folder");
  return { folderId: row.id, projectId: row.projectId };
}

export async function resolveBoard(
  tx: Tx,
  boardId: string,
): Promise<{ boardId: string; projectId: string; workspaceId: string; folderId: string | null }> {
  const id = uuidOrNull(boardId);
  if (id === null) throw new NotFound("board");
  const [row] = await tx
    .select({
      id: boards.id,
      projectId: boards.projectId,
      workspaceId: boards.workspaceId,
      folderId: boards.folderId,
    })
    .from(boards)
    .where(eq(boards.id, id));
  if (row === undefined) throw new NotFound("board");
  return {
    boardId: row.id,
    projectId: row.projectId,
    workspaceId: row.workspaceId,
    folderId: row.folderId,
  };
}

/** Bloquea un tablero ya resuelto (tras su proyecto); `NotFound` si se borró entretanto. */
export async function lockBoard(tx: Tx, boardId: string, lock: LockMode): Promise<void> {
  const [row] = await tx
    .select({ id: boards.id })
    .from(boards)
    .where(eq(boards.id, boardId))
    .for(lock);
  if (row === undefined) throw new NotFound("board");
}

/**
 * Turno para elegir la posición de una carpeta o un tablero en el proyecto: dos altas a la vez
 * leerían la misma última posición y guardarían la misma clave. Se toma tras bloquear el proyecto.
 */
export async function lockSiblingPositions(tx: Tx, projectId: string): Promise<void> {
  await requireReadCommitted(tx);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`foco.structure:${projectId}`}))`);
}

/** La posición al final de una carpeta, o de los tableros sin ella. Con el turno tomado. */
export async function lastBoardPosition(
  tx: Tx,
  projectId: string,
  folderId: string | null,
): Promise<string> {
  const [last] = await tx
    .select({ position: boards.position })
    .from(boards)
    .where(
      and(
        eq(boards.projectId, projectId),
        folderId === null ? isNull(boards.folderId) : eq(boards.folderId, folderId),
      ),
    )
    .orderBy(desc(boards.position))
    .limit(1);
  return generateKeyBetween(last?.position ?? null, null);
}

/**
 * Elegir una posición tras esperar un bloqueo exige ver lo que confirmó quien lo tenía. Con una
 * instantánea fija (una transacción exterior en REPEATABLE READ, donde `writeUseCase` solo abre un
 * savepoint) la lectura siguiente no lo vería y repetiría clave.
 */
export async function requireReadCommitted(tx: Tx): Promise<void> {
  const { rows } = (await tx.execute(
    sql`SELECT current_setting('transaction_isolation') AS level`,
  )) as unknown as { rows: { level: string }[] };
  if (rows[0]?.level !== "read committed") {
    throw new Error("las posiciones de la estructura necesitan READ COMMITTED");
  }
}
