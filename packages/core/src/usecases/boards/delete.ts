// Borrar un tablero (PRD §7.3, DP-17): owner y admin (`structure.manage`), y solo si no tiene
// tareas, tampoco en la papelera (FLUJO: un tablero con tareas pide transferirlas antes). Bloquea el
// tablero antes de mirarlo: quien crea una tarea en él lo tiene bloqueado para compartir.
import { eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { boards, tasks } from "../../db/schema/work";
import { Conflict } from "../../errors";
import { eventActor } from "../../events/actor";
import { lockBoard, resolveBoard, resolveProject } from "../../work/resolve";
import { writeUseCase } from "../define";

export const deleteBoard = writeUseCase(
  "boards.delete",
  async ({ tx, emit }, input: { actor: Actor; boardId: string }) => {
    const board = await resolveBoard(tx, input.boardId);
    const project = await resolveProject(tx, board.projectId, "share");
    await authorize(tx, input.actor, "structure.manage", project);
    if (project.archived) throw new Conflict("project_archived");
    await lockBoard(tx, board.boardId, "update");
    const [inside] = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.boardId, board.boardId))
      .limit(1);
    if (inside !== undefined) throw new Conflict("board_not_empty");
    await tx.delete(boards).where(eq(boards.id, board.boardId));
    await emit({
      type: "board.deleted",
      workspaceId: project.workspaceId,
      projectId: project.projectId,
      boardId: board.boardId,
      actor: eventActor(input.actor),
      payload: {},
    });
  },
);
