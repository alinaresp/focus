// Inicio tras entrar (FLUJO, mapa de rutas): Mis tareas del workspace activo. Si el activo no es uno
// de sus workspaces como persona del equipo, el primero de ellos por nombre, y la web lo activa. Un
// guest sin otra membresía va a lo compartido; sin ningún workspace, a crear uno si puede (si no,
// también a lo compartido, donde se le explica que aún no tiene nada). Solo la sesión web.
import { asc, eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { member, organization } from "../../db/schema/auth";
import { Forbidden } from "../../errors";
import { workspaceCreator } from "../../workspaces/creators";
import { readUseCase } from "../define";

export type Home =
  | {
      to: "workspace";
      workspace: { workspaceId: string; name: string; key: string; slug: string };
      /** El workspace no es el activo de la sesión: la web llama a `set-active`. */
      activate: boolean;
      /** El activo que se vio (o `null`): la web solo lo sustituye si sigue siendo ese. */
      seenActive: string | null;
    }
  | { to: "shared" }
  | { to: "create" };

export const resolveHome = readUseCase(
  "workspaces.home",
  async (tx, input: { actor: Actor; signupEmails: readonly string[] }): Promise<Home> => {
    const { actor } = input;
    if (actor.via !== "session") throw new Forbidden("account", "workspace.read");
    const memberships = await tx
      .select({
        workspaceId: organization.id,
        name: organization.name,
        key: organization.key,
        slug: organization.slug,
        role: member.role,
      })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(eq(member.userId, actor.userId))
      .orderBy(asc(organization.name), asc(organization.id));
    const team = memberships.filter((row) => row.role !== "guest");
    if (team.length === 0) {
      if (memberships.length > 0) return { to: "shared" };
      const creator = await workspaceCreator(tx, actor, input.signupEmails);
      return creator === null ? { to: "shared" } : { to: "create" };
    }
    const chosen = team.find((row) => row.workspaceId === actor.activeWorkspaceId) ?? team[0]!;
    const { role: _role, ...workspace } = chosen;
    return {
      to: "workspace",
      workspace,
      activate: chosen.workspaceId !== actor.activeWorkspaceId,
      seenActive: actor.activeWorkspaceId,
    };
  },
);
