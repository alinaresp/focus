// Mover un tablero a otra carpeta de su proyecto, o fuera de todas: owner, admin y member
// (`structure.create`), salvo en un proyecto archivado. Va al final de su sitio nuevo, y su dirección
// no cambia. Una carpeta de otro proyecto no existe para él (idor.board-in-folder-of-other-project).
import { eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { boards } from "../../db/schema/work";
import { Conflict } from "../../errors";
import { eventActor } from "../../events/actor";
import {
  lastBoardPosition,
  lockBoard,
  lockSiblingPositions,
  resolveBoard,
  resolveFolderIn,
  resolveProject,
} from "../../work/resolve";
import { NothingChanged, writeUseCase } from "../define";

export const moveBoard = writeUseCase(
  "boards.move",
  async (
    { tx, emit },
    input: { actor: Actor; boardId: string; folderId: string | null },
  ): Promise<{ folderId: string | null }> => {
    const { boardId, projectId } = await resolveBoard(tx, input.boardId);
    const project = await resolveProject(tx, projectId, "share");
    await authorize(tx, input.actor, "structure.create", project);
    if (project.archived) throw new Conflict("project_archived");
    const folderId =
      input.folderId === null
        ? null
        : await resolveFolderIn(tx, projectId, input.folderId, "share");
    await lockSiblingPositions(tx, projectId);
    await lockBoard(tx, boardId, "no key update");
    // Con el turno: otra persona pudo moverlo mientras se esperaba.
    const { folderId: from } = await resolveBoard(tx, boardId);
    if (from === folderId) throw new NothingChanged({ folderId });
    await tx
      .update(boards)
      .set({ folderId, position: await lastBoardPosition(tx, projectId, folderId) })
      .where(eq(boards.id, boardId));
    await emit({
      type: "board.moved",
      workspaceId: project.workspaceId,
      projectId,
      boardId,
      actor: eventActor(input.actor),
      payload: { folderId },
    });
    return { folderId };
  },
);
