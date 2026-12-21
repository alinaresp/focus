// Ajustes de un workspace por su dirección (FLUJO §5): sus datos, el rol de quien mira y qué puede
// hacer allí, decidido por `can()`. Las pantallas solo muestran lo que este resultado permite; cada
// acción vuelve a comprobarse en su caso de uso. Un guest no ve los ajustes (Forbidden); alguien de
// fuera o una dirección inexistente, 404.
import { and, eq } from "drizzle-orm";
import { type Action, type Actor, authorize, can } from "../../auth/can";
import { memberRole, type MemberRole } from "../../auth/roles";
import { member, organization } from "../../db/schema/auth";
import { NotFound } from "../../errors";
import { readUseCase } from "../define";

export interface WorkspaceSettings {
  workspaceId: string;
  name: string;
  key: string;
  slug: string;
  role: MemberRole;
  allowed: { rename: boolean; manageMembers: boolean; delete: boolean; transfer: boolean };
  /** El activo de la sesión (o `null`): si no es este, la web lo cambia al abrir los ajustes. */
  seenActive: string | null;
}

const SLUG_SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const workspaceSettings = readUseCase(
  "workspaces.settings",
  async (tx, input: { actor: Actor; slug: string }): Promise<WorkspaceSettings> => {
    const { actor } = input;
    // Una dirección que `naming` nunca genera no existe: 404 sin llegar a la base.
    if (!SLUG_SHAPE.test(input.slug)) throw new NotFound("workspace");
    const [row] = await tx
      .select({
        workspaceId: organization.id,
        name: organization.name,
        key: organization.key,
        slug: organization.slug,
      })
      .from(organization)
      .where(eq(organization.slug, input.slug));
    if (row === undefined) throw new NotFound("workspace");
    const workspace = { kind: "workspace" as const, workspaceId: row.workspaceId };
    await authorize(tx, actor, "members.list", workspace);
    if (actor.via !== "session" && actor.via !== "token") throw new NotFound("workspace");
    const [membership] = await tx
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, row.workspaceId), eq(member.userId, actor.userId)));
    if (membership === undefined) throw new NotFound("workspace");
    // `can()` ya niega administrar con un token (sin scope para esas acciones, TRD §6).
    const allowedTo = (action: Action) => can(tx, actor, action, workspace);
    return {
      ...row,
      role: memberRole.parse(membership.role),
      seenActive: actor.activeWorkspaceId,
      allowed: {
        rename: await allowedTo("workspace.manage"),
        manageMembers: await allowedTo("members.manage"),
        delete: await allowedTo("workspace.delete"),
        transfer: await allowedTo("workspace.transfer"),
      },
    };
  },
);
