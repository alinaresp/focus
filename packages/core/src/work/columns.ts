// Contexto común de la gestión de columnas (PRD §6.4, D27): owner y admin (`structure.manage`, nunca
// con un token), en un proyecto sin archivar. Bloquea workspace → proyecto → tablero
// (`FOR NO KEY UPDATE`): los cambios de columnas de un tablero van de uno en uno y esperan a quien
// crea o mueve tareas en él. Un id de columna ajeno, inexistente o mal formado es `NotFound`.
import { and, eq } from "drizzle-orm";
import { type Actor, authorize } from "../auth/can";
import type { Tx } from "../db/client";
import { columns } from "../db/schema/work";
import { Conflict, NotFound } from "../errors";
import { uuidOrNull } from "../schemas/id";
import { lockBoard, requireReadCommitted, resolveBoard, resolveProject } from "./resolve";

export interface BoardScope {
  workspaceId: string;
  projectId: string;
  boardId: string;
}

/** El tablero ya bloqueado para cambiar sus columnas, con el permiso comprobado. */
export async function manageColumnsOf(tx: Tx, actor: Actor, boardId: string): Promise<BoardScope> {
  const board = await resolveBoard(tx, boardId);
  const project = await resolveProject(tx, board.projectId, "share");
  await authorize(tx, actor, "structure.manage", project);
  if (project.archived) throw new Conflict("project_archived");
  await lockBoard(tx, board.boardId, "no key update");
  await requireReadCommitted(tx);
  return { workspaceId: project.workspaceId, projectId: project.projectId, boardId: board.boardId };
}

export interface ColumnRow {
  id: string;
  name: string;
  category: string;
  position: string;
}

/** La columna, con su tablero bloqueado; la de otro tablero o workspace no existe. */
export async function manageColumn(
  tx: Tx,
  actor: Actor,
  columnId: string,
): Promise<{ scope: BoardScope; column: ColumnRow }> {
  const id = uuidOrNull(columnId);
  if (id === null) throw new NotFound("column");
  const [found] = await tx
    .select({ boardId: columns.boardId })
    .from(columns)
    .where(eq(columns.id, id));
  if (found === undefined) throw new NotFound("column");
  const scope = await manageColumnsOf(tx, actor, found.boardId);
  const column = await columnIn(tx, scope.boardId, id);
  if (column === undefined) throw new NotFound("column");
  return { scope, column };
}

/** Una columna de ese tablero, releída tras el bloqueo. */
export async function columnIn(
  tx: Tx,
  boardId: string,
  columnId: string,
): Promise<ColumnRow | undefined> {
  const id = uuidOrNull(columnId);
  if (id === null) return undefined;
  const [row] = await tx
    .select({
      id: columns.id,
      name: columns.name,
      category: columns.category,
      position: columns.position,
    })
    .from(columns)
    .where(and(eq(columns.id, id), eq(columns.boardId, boardId)));
  return row;
}

/** Las columnas del tablero en orden. */
export async function columnsOf(tx: Tx, boardId: string): Promise<ColumnRow[]> {
  return tx
    .select({
      id: columns.id,
      name: columns.name,
      category: columns.category,
      position: columns.position,
    })
    .from(columns)
    .where(eq(columns.boardId, boardId))
    .orderBy(columns.position);
}
