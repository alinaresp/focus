// Renombrar un proyecto: owner, admin y member (`structure.create`). El slug no cambia: los enlaces
// siguen valiendo. Un proyecto archivado es de solo lectura (PRD §7.2).
import { eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { projects } from "../../db/schema/work";
import { Conflict, Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { structureName } from "../../schemas/structure";
import { resolveProject } from "../../work/resolve";
import { writeUseCase } from "../define";

export const renameProject = writeUseCase(
  "projects.rename",
  async ({ tx, emit }, input: { actor: Actor; projectId: string; name: string }) => {
    const project = await resolveProject(tx, input.projectId, "no key update");
    await authorize(tx, input.actor, "structure.create", project);
    if (project.archived) throw new Conflict("project_archived");
    const name = structureName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    await tx.update(projects).set({ name: name.data }).where(eq(projects.id, project.projectId));
    await emit({
      type: "project.renamed",
      workspaceId: project.workspaceId,
      projectId: project.projectId,
      actor: eventActor(input.actor),
      payload: { name: name.data },
    });
    return { name: name.data };
  },
);
