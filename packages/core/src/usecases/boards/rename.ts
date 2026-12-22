// Renombrar un tablero: owner, admin y member (`structure.create`), salvo en un proyecto archivado.
// El slug no cambia.
import { eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { boards } from "../../db/schema/work";
import { Conflict, Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { structureName } from "../../schemas/structure";
import { resolveBoard, resolveProject } from "../../work/resolve";
import { writeUseCase } from "../define";

export const renameBoard = writeUseCase(
  "boards.rename",
  async ({ tx, emit }, input: { actor: Actor; boardId: string; name: string }) => {
    const board = await resolveBoard(tx, input.boardId);
    const project = await resolveProject(tx, board.projectId, "share");
    await authorize(tx, input.actor, "structure.create", project);
    if (project.archived) throw new Conflict("project_archived");
    const name = structureName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    const updated = await tx
      .update(boards)
      .set({ name: name.data })
      .where(eq(boards.id, board.boardId))
      .returning({ id: boards.id });
    if (updated.length === 0) throw new NotFound("board");
    await emit({
      type: "board.renamed",
      workspaceId: project.workspaceId,
      projectId: project.projectId,
      boardId: board.boardId,
      actor: eventActor(input.actor),
      payload: { name: name.data },
    });
    return { name: name.data };
  },
);
