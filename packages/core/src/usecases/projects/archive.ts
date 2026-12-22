// Archivar un proyecto (PRD §7.2): owner y admin (`structure.manage`). Queda de solo lectura y sale
// de «Mis tareas», la búsqueda y los listados; los proyectos no se borran (DP-17). Bloquea el
// proyecto: quien está creando algo dentro termina antes.
import { eq, sql } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { projects } from "../../db/schema/work";
import { Conflict } from "../../errors";
import { eventActor } from "../../events/actor";
import { resolveProject } from "../../work/resolve";
import { writeUseCase } from "../define";

export const archiveProject = writeUseCase(
  "projects.archive",
  async ({ tx, emit }, input: { actor: Actor; projectId: string }) => {
    const project = await resolveProject(tx, input.projectId, "no key update");
    await authorize(tx, input.actor, "structure.manage", project);
    if (project.archived) throw new Conflict("project_archived");
    await tx
      .update(projects)
      .set({ archivedAt: sql`now()` as unknown as string })
      .where(eq(projects.id, project.projectId));
    await emit({
      type: "project.archived",
      workspaceId: project.workspaceId,
      projectId: project.projectId,
      actor: eventActor(input.actor),
      payload: {},
    });
  },
);
