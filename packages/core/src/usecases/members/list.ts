// Personas de un workspace (PRD §6.3.4, DP-06; FLUJO §5). Owner y admin con sesión ven nombre,
// handle, avatar, email, rol, grants e invitaciones pendientes; un member (y cualquier token, que
// nunca administra) solo nombre, handle y avatar; un guest no ve la lista.
import { and, asc, eq, sql } from "drizzle-orm";
import { type Actor, authorize, can } from "../../auth/can";
import { resolveWorkspace } from "../../auth/resolve";
import type { GrantLevel, GrantResourceType, MemberRole } from "../../auth/roles";
import { invitation, member, user } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { readUseCase } from "../define";

export interface PersonBasic {
  userId: string;
  name: string;
  handle: string;
  image: string | null;
}

export interface PersonManaged extends PersonBasic {
  email: string;
  role: MemberRole;
  grants: { resourceType: GrantResourceType; resourceId: string; level: GrantLevel }[];
}

export interface PendingInvitation {
  invitationId: string;
  email: string;
  role: string;
  grant: unknown;
  /** ISO 8601 en UTC. */
  expiresAt: string;
  expired: boolean;
}

export type PeopleList =
  | { view: "basic"; people: PersonBasic[] }
  | { view: "manage"; people: PersonManaged[]; invitations: PendingInvitation[] };

export const listMembers = readUseCase(
  "members.list",
  async (tx, input: { actor: Actor; workspaceId: string }): Promise<PeopleList> => {
    const workspace = await resolveWorkspace(tx, input.workspaceId);
    await authorize(tx, input.actor, "members.list", workspace);
    const workspaceId = workspace.workspaceId;
    const rows = await tx
      .select({
        userId: user.id,
        name: user.name,
        handle: user.handle,
        image: user.image,
        email: user.email,
        role: member.role,
      })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, workspaceId))
      .orderBy(asc(user.handle));
    const manage =
      input.actor.via === "session" && (await can(tx, input.actor, "members.manage", workspace));
    if (!manage) {
      return {
        view: "basic",
        people: rows.map(({ userId, name, handle, image }) => ({ userId, name, handle, image })),
      };
    }
    const granted = await tx
      .select({
        userId: grants.userId,
        resourceType: grants.resourceType,
        resourceId: grants.resourceId,
        level: grants.level,
      })
      .from(grants)
      .where(eq(grants.workspaceId, workspaceId));
    const pending = await tx
      .select({
        invitationId: invitation.id,
        email: invitation.email,
        role: invitation.role,
        grant: invitation.grant,
        expiresAt: sql<string>`to_char(${invitation.expiresAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`,
        expired: sql<boolean>`${invitation.expiresAt} <= now()`,
      })
      .from(invitation)
      .where(and(eq(invitation.organizationId, workspaceId), eq(invitation.status, "pending")))
      .orderBy(asc(invitation.createdAt));
    return {
      view: "manage",
      people: rows.map((row) => ({
        ...row,
        role: row.role as MemberRole,
        grants: granted
          .filter((g) => g.userId === row.userId)
          .map(({ resourceType, resourceId, level }) => ({
            resourceType: resourceType as GrantResourceType,
            resourceId,
            level: level as GrantLevel,
          })),
      })),
      invitations: pending.map((row) => ({ ...row, role: row.role ?? "member" })),
    };
  },
);
