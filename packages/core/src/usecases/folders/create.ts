// Crear una carpeta en un proyecto (PRD §7.1): owner, admin y member (`structure.create`). Va al
// final de las carpetas del proyecto.
import { desc, eq } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import { type Actor, authorize } from "../../auth/can";
import { folders } from "../../db/schema/work";
import { Conflict, Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { structureName } from "../../schemas/structure";
import { lockSiblingPositions, requireDeclaredWorkspace, resolveProject } from "../../work/resolve";
import { writeUseCase } from "../define";

export const createFolder = writeUseCase(
  "folders.create",
  async (
    { tx, emit },
    input: { actor: Actor; projectId: string; name: string },
  ): Promise<{ folderId: string }> => {
    const project = await resolveProject(tx, input.projectId, "share");
    requireDeclaredWorkspace(input.actor, project, "project");
    await authorize(tx, input.actor, "structure.create", project);
    if (project.archived) throw new Conflict("project_archived");
    const name = structureName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    await lockSiblingPositions(tx, project.projectId);
    const [last] = await tx
      .select({ position: folders.position })
      .from(folders)
      .where(eq(folders.projectId, project.projectId))
      .orderBy(desc(folders.position))
      .limit(1);
    const [row] = await tx
      .insert(folders)
      .values({
        projectId: project.projectId,
        name: name.data,
        position: generateKeyBetween(last?.position ?? null, null),
      })
      .returning({ id: folders.id });
    await emit({
      type: "folder.created",
      workspaceId: project.workspaceId,
      projectId: project.projectId,
      actor: eventActor(input.actor),
      payload: { folderId: row!.id, name: name.data },
    });
    return { folderId: row!.id };
  },
);
