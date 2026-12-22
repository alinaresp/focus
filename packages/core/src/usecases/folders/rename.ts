// Renombrar una carpeta: owner, admin y member (`structure.create`), salvo en un proyecto archivado.
import { eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { folders } from "../../db/schema/work";
import { Conflict, Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { structureName } from "../../schemas/structure";
import { resolveFolder, resolveProject } from "../../work/resolve";
import { writeUseCase } from "../define";

export const renameFolder = writeUseCase(
  "folders.rename",
  async ({ tx, emit }, input: { actor: Actor; folderId: string; name: string }) => {
    const folder = await resolveFolder(tx, input.folderId);
    const project = await resolveProject(tx, folder.projectId, "share");
    await authorize(tx, input.actor, "structure.create", project);
    if (project.archived) throw new Conflict("project_archived");
    const name = structureName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    const updated = await tx
      .update(folders)
      .set({ name: name.data })
      .where(eq(folders.id, folder.folderId))
      .returning({ id: folders.id });
    // Borrada entre la resolución y la escritura.
    if (updated.length === 0) throw new NotFound("folder");
    await emit({
      type: "folder.renamed",
      workspaceId: project.workspaceId,
      projectId: project.projectId,
      actor: eventActor(input.actor),
      payload: { folderId: folder.folderId, name: name.data },
    });
    return { name: name.data };
  },
);
