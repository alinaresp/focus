// La regla de lectura de `can()` para muchas cuentas y recursos a la vez (el reparto en tiempo real,
// TRD §8): lee de una vez las membresías y los grants, y decide en memoria. Que coincide con `can()`
// en cada rol y cada nivel de grant lo comprueba su test.
import { and } from "drizzle-orm";
import type { Tx } from "../db/client";
import { inUuids } from "../db/in-uuids";
import { member } from "../db/schema/auth";
import { grants } from "../db/schema/grants";
import { type ResolvedResource, roleAllows } from "./can";
import type { MemberRole } from "./roles";

export interface ReadAccess {
  /** Su rol en ese workspace; `undefined` si no es miembro. */
  role(userId: string, workspaceId: string): MemberRole | undefined;
  /** `workspace.subscribe`, `project.read` o `task.read`, según el recurso. */
  reads(userId: string, resource: ReadableResource): boolean;
}

export type ReadableResource = Exclude<ResolvedResource, { kind: "account" }>;

const READ_ACTION = {
  workspace: "workspace.subscribe",
  project: "project.read",
  task: "task.read",
} as const;

export async function loadReadAccess(
  tx: Tx,
  userIds: readonly string[],
  workspaceIds: readonly string[],
): Promise<ReadAccess> {
  const users = [...new Set(userIds)];
  const workspaces = [...new Set(workspaceIds)];
  const roles = new Map<string, MemberRole>();
  const granted = new Set<string>();
  if (users.length > 0 && workspaces.length > 0) {
    const members = await tx
      .select({ workspaceId: member.organizationId, userId: member.userId, role: member.role })
      .from(member)
      .where(and(inUuids(member.organizationId, workspaces), inUuids(member.userId, users)));
    for (const row of members) {
      roles.set(`${row.workspaceId}/${row.userId}`, row.role as MemberRole);
    }
    const guests = members.filter((row) => row.role === "guest").map((row) => row.userId);
    if (guests.length > 0) {
      const rows = await tx
        .select({
          userId: grants.userId,
          workspaceId: grants.workspaceId,
          type: grants.resourceType,
          id: grants.resourceId,
        })
        .from(grants)
        .where(and(inUuids(grants.workspaceId, workspaces), inUuids(grants.userId, guests)));
      // Cualquier nivel deja leer: `view` es el mínimo.
      for (const row of rows) {
        granted.add(`${row.workspaceId}/${row.userId}/${row.type}/${row.id}`);
      }
    }
  }
  const role = (userId: string, workspaceId: string) => roles.get(`${workspaceId}/${userId}`);
  return {
    role,
    reads(userId, resource) {
      const own = role(userId, resource.workspaceId);
      if (own === undefined) return false;
      if (own !== "guest") return roleAllows(own, READ_ACTION[resource.kind]);
      if (resource.kind === "workspace") return false;
      const has = (type: "project" | "task", id: string) =>
        granted.has(`${resource.workspaceId}/${userId}/${type}/${id}`);
      if (has("project", resource.projectId)) return true;
      if (resource.kind === "project") return false;
      return (
        has("task", resource.taskId) ||
        (resource.parentTaskId !== null && has("task", resource.parentTaskId))
      );
    },
  };
}
