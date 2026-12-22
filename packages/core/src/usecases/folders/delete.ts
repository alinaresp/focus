// Borrar una carpeta (PRD §7.3, DP-17): owner y admin (`structure.manage`), y solo vacía. Bloquea la
// carpeta antes de mirar si tiene tableros: quien crea uno dentro a la vez la tiene bloqueada para
// compartir, así que o termina antes (y la carpeta ya no está vacía) o ve que no existe.
import { eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { boards, folders } from "../../db/schema/work";
import { Conflict } from "../../errors";
import { eventActor } from "../../events/actor";
import { resolveFolder, resolveFolderIn, resolveProject } from "../../work/resolve";
import { writeUseCase } from "../define";

export const deleteFolder = writeUseCase(
  "folders.delete",
  async ({ tx, emit }, input: { actor: Actor; folderId: string }) => {
    const folder = await resolveFolder(tx, input.folderId);
    const project = await resolveProject(tx, folder.projectId, "share");
    await authorize(tx, input.actor, "structure.manage", project);
    if (project.archived) throw new Conflict("project_archived");
    await resolveFolderIn(tx, project.projectId, folder.folderId, "update");
    const [inside] = await tx
      .select({ id: boards.id })
      .from(boards)
      .where(eq(boards.folderId, folder.folderId))
      .limit(1);
    if (inside !== undefined) throw new Conflict("folder_not_empty");
    await tx.delete(folders).where(eq(folders.id, folder.folderId));
    await emit({
      type: "folder.deleted",
      workspaceId: project.workspaceId,
      projectId: project.projectId,
      actor: eventActor(input.actor),
      payload: { folderId: folder.folderId },
    });
  },
);
