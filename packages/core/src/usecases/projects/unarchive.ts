// Desarchivar un proyecto (PRD §7.2): owner y admin (`structure.manage`); vuelve a los listados.
import { eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { projects } from "../../db/schema/work";
import { Conflict } from "../../errors";
import { eventActor } from "../../events/actor";
import { resolveProject } from "../../work/resolve";
import { writeUseCase } from "../define";

export const unarchiveProject = writeUseCase(
  "projects.unarchive",
  async ({ tx, emit }, input: { actor: Actor; projectId: string }) => {
    const project = await resolveProject(tx, input.projectId, "no key update");
    await authorize(tx, input.actor, "structure.manage", project);
    if (!project.archived) throw new Conflict("project_not_archived");
    await tx.update(projects).set({ archivedAt: null }).where(eq(projects.id, project.projectId));
    await emit({
      type: "project.unarchived",
      workspaceId: project.workspaceId,
      projectId: project.projectId,
      actor: eventActor(input.actor),
      payload: {},
    });
  },
);
