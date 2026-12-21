// Renombrar un workspace: owner y admin (`workspace.manage`). La clave y el slug no cambian.
import { eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { lockWorkspaceForWrite } from "../../auth/resolve";
import { organization } from "../../db/schema/auth";
import { Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { workspaceName } from "../../schemas/workspace";
import { writeUseCase } from "../define";

export const renameWorkspace = writeUseCase(
  "workspaces.rename",
  async ({ tx, emit }, input: { actor: Actor; workspaceId: string; name: string }) => {
    // Como la gestión de personas: un cambio de rol que gane el candado se ve al autorizar.
    const workspace = await lockWorkspaceForWrite(tx, input.workspaceId, "manage");
    await authorize(tx, input.actor, "workspace.manage", workspace);
    const name = workspaceName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    const updated = await tx
      .update(organization)
      .set({ name: name.data })
      .where(eq(organization.id, workspace.workspaceId))
      .returning({ id: organization.id });
    // Borrado entre la comprobación y la escritura: ya no existe.
    if (updated.length === 0) throw new NotFound("workspace");
    await emit({
      type: "workspace.renamed",
      workspaceId: workspace.workspaceId,
      actor: eventActor(input.actor),
      payload: { name: name.data },
    });
    return { name: name.data };
  },
);
