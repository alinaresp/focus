// Crear un tag del workspace (PRD §7.1, DP-02): owner, admin y member (`structure.create`).
import { type Actor, authorize } from "../../auth/can";
import { lockWorkspaceForWrite } from "../../auth/resolve";
import { tags } from "../../db/schema/work";
import { Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { tagName } from "../../schemas/structure";
import { withUniqueTagName } from "../../work/tags";
import { writeUseCase } from "../define";

export const createTag = writeUseCase(
  "tags.create",
  async (
    { tx, emit },
    input: { actor: Actor; workspaceId: string; name: string },
  ): Promise<{ tagId: string }> => {
    // `FOR KEY SHARE`: borrar el workspace espera a que el tag exista o no.
    const workspace = await lockWorkspaceForWrite(tx, input.workspaceId, "accept");
    await authorize(tx, input.actor, "structure.create", workspace);
    const name = tagName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    const tagId = await withUniqueTagName(tx, workspace.workspaceId, async (savepoint) => {
      const [row] = await savepoint
        .insert(tags)
        .values({ workspaceId: workspace.workspaceId, name: name.data })
        .returning({ id: tags.id });
      return row!.id;
    });
    await emit({
      type: "tag.created",
      workspaceId: workspace.workspaceId,
      actor: eventActor(input.actor),
      payload: { tagId, name: name.data },
    });
    return { tagId };
  },
);
