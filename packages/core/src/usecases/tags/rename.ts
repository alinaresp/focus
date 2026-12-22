// Renombrar un tag: owner, admin y member (`structure.create`) del workspace del tag. Quien no ve
// los tags del workspace (un guest, que solo ve los de sus tareas) recibe 404, igual que con uno que
// no existe; quien los ve sin poder cambiarlos (un token de lectura), 403.
import { eq } from "drizzle-orm";
import { type Actor, can } from "../../auth/can";
import { lockWorkspaceForWrite } from "../../auth/resolve";
import { tags } from "../../db/schema/work";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { uuidOrNull } from "../../schemas/id";
import { tagName } from "../../schemas/structure";
import { withUniqueTagName } from "../../work/tags";
import { writeUseCase } from "../define";

export const renameTag = writeUseCase(
  "tags.rename",
  async ({ tx, emit }, input: { actor: Actor; tagId: string; name: string }) => {
    const id = uuidOrNull(input.tagId);
    if (id === null) throw new NotFound("tag");
    const [found] = await tx
      .select({ workspaceId: tags.workspaceId })
      .from(tags)
      .where(eq(tags.id, id));
    if (found === undefined) throw new NotFound("tag");
    // Workspace antes que el tag (el orden de work/resolve.ts).
    const workspace = await lockWorkspaceForWrite(tx, found.workspaceId, "accept");
    const [tag] = await tx
      .select({ id: tags.id, workspaceId: tags.workspaceId })
      .from(tags)
      .where(eq(tags.id, id))
      .for("no key update");
    if (tag === undefined) throw new NotFound("tag");
    if (!(await can(tx, input.actor, "structure.create", workspace))) {
      throw (await can(tx, input.actor, "workspace.subscribe", workspace))
        ? new Forbidden("tag", "structure.create")
        : new NotFound("tag");
    }
    const name = tagName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    await withUniqueTagName(tx, tag.workspaceId, (savepoint) =>
      savepoint.update(tags).set({ name: name.data }).where(eq(tags.id, tag.id)),
    );
    await emit({
      type: "tag.renamed",
      workspaceId: tag.workspaceId,
      actor: eventActor(input.actor),
      payload: { tagId: tag.id, name: name.data },
    });
    return { name: name.data };
  },
);
