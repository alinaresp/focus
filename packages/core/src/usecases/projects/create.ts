// Crear un proyecto (PRD §7.1, DP-02): owner, admin y member (`structure.create`), en el workspace
// que se indica (el activo, para la web). El slug sale del nombre y es único en el workspace.
import { and, eq, like } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { lockWorkspaceForWrite } from "../../auth/resolve";
import { projects } from "../../db/schema/work";
import { Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { structureName } from "../../schemas/structure";
import { insertWithFreeSlug } from "../../work/slug";
import { writeUseCase } from "../define";

export const createProject = writeUseCase(
  "projects.create",
  async (
    { tx, emit },
    input: { actor: Actor; workspaceId: string; name: string },
  ): Promise<{ projectId: string; slug: string }> => {
    // `FOR KEY SHARE`: borrar el workspace espera a que el proyecto exista o no.
    const workspace = await lockWorkspaceForWrite(tx, input.workspaceId, "accept");
    await authorize(tx, input.actor, "structure.create", workspace);
    const name = structureName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    const { value: projectId, slug } = await insertWithFreeSlug(tx, {
      name: name.data,
      fallback: "proyecto",
      taken: async (prefix) =>
        (
          await tx
            .select({ slug: projects.slug })
            .from(projects)
            .where(
              and(
                eq(projects.workspaceId, workspace.workspaceId),
                like(projects.slug, `${prefix}%`),
              ),
            )
        ).map((row) => row.slug),
      insert: async (savepoint, slug) => {
        const [row] = await savepoint
          .insert(projects)
          .values({ workspaceId: workspace.workspaceId, name: name.data, slug })
          .returning({ id: projects.id });
        return row!.id;
      },
    });
    await emit({
      type: "project.created",
      workspaceId: workspace.workspaceId,
      projectId,
      actor: eventActor(input.actor),
      payload: { name: name.data, slug },
    });
    return { projectId, slug };
  },
);
