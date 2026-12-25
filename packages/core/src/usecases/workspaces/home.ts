// Inicio tras entrar (FLUJO, mapa de rutas): Mis tareas del workspace activo. Si el activo no es uno
// de sus workspaces como persona del equipo, el primero de ellos por nombre, y la web lo activa. Un
// guest sin otra membresía va a lo compartido; sin ningún workspace, a crear uno si puede (si no,
// también a lo compartido, donde se le explica que aún no tiene nada). Quien no puede crearlo y
// tiene una invitación pendiente (se registró desde ella) vuelve a esa invitación (FLUJO §1 y §4).
// Con `slug` (un enlace a Mis tareas desde un workspace), ese antes que el activo; si no es de los
// suyos, como si no viniera. Solo la sesión web.
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { invitation, member, organization, user } from "../../db/schema/auth";
import { Forbidden } from "../../errors";
import { usableAccess } from "../../invitations/usable";
import { workspaceCreator } from "../../workspaces/creators";
import { readUseCase } from "../define";

export type Home =
  | {
      to: "workspace";
      workspace: { workspaceId: string; name: string; key: string; slug: string };
      /** El workspace no es el activo de la sesión: la web lo activa (`session.setActive`). */
      activate: boolean;
      /** El activo que se vio (o `null`): la web solo lo sustituye si sigue siendo ese. */
      seenActive: string | null;
    }
  /** El activo puede ser uno donde es guest: la web enseña su marco. */
  | { to: "shared"; seenActive: string | null }
  | { to: "create" }
  | { to: "invitation"; invitationId: string };

export const resolveHome = readUseCase(
  "workspaces.home",
  async (
    tx,
    input: { actor: Actor; signupEmails: readonly string[]; slug?: string },
  ): Promise<Home> => {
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
      const shared = { to: "shared", seenActive: actor.activeWorkspaceId } as const;
      if (memberships.length > 0) return shared;
      const creator = await workspaceCreator(tx, actor, input.signupEmails);
      if (creator !== null) return { to: "create" };
      // La más reciente de las pendientes y vigentes para su email (verificado: hay sesión) que
      // aceptar no rechazaría.
      const pending = await tx
        .select({
          id: invitation.id,
          workspaceId: invitation.organizationId,
          role: invitation.role,
          grant: invitation.grant,
        })
        .from(invitation)
        .innerJoin(user, eq(sql`lower(${user.email})`, invitation.email))
        .where(
          and(
            eq(user.id, actor.userId),
            eq(user.emailVerified, true),
            eq(invitation.status, "pending"),
            sql`${invitation.expiresAt} > clock_timestamp()`,
          ),
        )
        // Todas: hay como mucho una pendiente por workspace y email.
        .orderBy(desc(invitation.createdAt), desc(invitation.id));
      for (const row of pending) {
        if ((await usableAccess(tx, row)) !== null)
          return { to: "invitation", invitationId: row.id };
      }
      return shared;
    }
    const chosen =
      team.find((row) => row.slug === input.slug) ??
      team.find((row) => row.workspaceId === actor.activeWorkspaceId) ??
      team[0]!;
    const { role: _role, ...workspace } = chosen;
    return {
      to: "workspace",
      workspace,
      activate: chosen.workspaceId !== actor.activeWorkspaceId,
      seenActive: actor.activeWorkspaceId,
    };
  },
);
