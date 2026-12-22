// Función de permisos (TRD §6, PRD §5). Solo la llaman los casos de uso de `core`, con el recurso
// ya resuelto desde la base: la membresía se busca en el workspace del recurso, nunca en el activo.
// Consulta la base en cada llamada, así que quitar una membresía o un grant surte efecto enseguida.
import { and, eq, inArray, or } from "drizzle-orm";
import type { Tx } from "../db/client";
import { member } from "../db/schema/auth";
import { grants } from "../db/schema/grants";
import { Forbidden, NotFound } from "../errors";
import type { GrantLevel, MemberRole } from "./roles";

export const ACTIONS = [
  "workspace.read",
  "workspace.subscribe",
  "workspace.manage",
  "workspace.delete",
  "workspace.transfer",
  "workspace.activity",
  "members.list",
  "members.manage",
  "structure.create",
  "structure.manage",
  "project.read",
  "project.write",
  "task.read",
  "task.comment",
  "task.write",
  "task.purge",
  "resource.people",
  "comment.moderate",
  "automation.manage",
  "tokens.manage",
  "pomodoro.use",
] as const;
export type Action = (typeof ACTIONS)[number];

export const SCOPES = ["read", "write", "pomodoro"] as const;
export type Scope = (typeof SCOPES)[number];

export type Actor =
  | { via: "session"; userId: string; activeWorkspaceId: string | null }
  | {
      via: "token";
      userId: string;
      activeWorkspaceId: string | null;
      scopes: readonly Scope[];
      tokenId: string;
      client: "cli" | "mcp";
      clientLabel?: string;
    }
  | { via: "system" }
  | { via: "automation"; userId: string; workspaceId: string; automationId: string };

/** Recurso resuelto por `core` desde la base, con su workspace, proyecto y tarea padre. */
export type ResolvedResource =
  | { kind: "account" }
  | { kind: "workspace"; workspaceId: string }
  | { kind: "project"; workspaceId: string; projectId: string }
  | {
      kind: "task";
      workspaceId: string;
      projectId: string;
      taskId: string;
      parentTaskId: string | null;
    };

/** Scope que un token necesita para cada acción; `null`, nunca con token (TRD §6, PRD §5.7). */
const TOKEN_SCOPE: Record<Action, Scope | null> = {
  "workspace.read": "read",
  "workspace.subscribe": "read",
  "workspace.activity": "read",
  "members.list": "read",
  "project.read": "read",
  "task.read": "read",
  "resource.people": "read",
  "project.write": "write",
  "task.comment": "write",
  "task.write": "write",
  "structure.create": "write",
  "pomodoro.use": "pomodoro",
  "workspace.manage": null,
  "workspace.delete": null,
  "workspace.transfer": null,
  "members.manage": null,
  "structure.manage": null,
  "task.purge": null,
  "comment.moderate": null,
  "automation.manage": null,
  "tokens.manage": null,
};

const ROLE_ACTIONS: Record<Exclude<MemberRole, "guest">, ReadonlySet<Action>> = {
  owner: new Set(ACTIONS.filter((a) => a !== "tokens.manage" && a !== "pomodoro.use")),
  admin: new Set(
    ACTIONS.filter(
      (a) =>
        a !== "workspace.delete" &&
        a !== "workspace.transfer" &&
        a !== "tokens.manage" &&
        a !== "pomodoro.use",
    ),
  ),
  member: new Set<Action>([
    "workspace.read",
    "workspace.subscribe",
    "workspace.activity",
    "members.list",
    "structure.create",
    "project.read",
    "project.write",
    "task.read",
    "task.comment",
    "task.write",
    "resource.people",
  ]),
};

/** Lo que un rol (no guest) permite en su workspace: la misma regla que `can()` aplica tras leer
 * la membresía. Para quien decide por muchas cuentas a la vez con una sola consulta (el reparto en
 * tiempo real); un guest nunca tiene acciones de workspace más allá de leerlo. */
export function roleAllows(role: MemberRole, action: Action): boolean {
  return role !== "guest" && ROLE_ACTIONS[role].has(action);
}

/** Acciones sobre algo que quien no las tiene no ve (el canal del workspace, su bitácora): al
 * denegarlas, `NotFound` aunque pueda leer el workspace. */
const INVISIBLE_ACTIONS: ReadonlySet<Action> = new Set([
  "workspace.subscribe",
  "workspace.activity",
]);

const LEVEL_RANK: Record<GrantLevel, number> = { view: 0, comment: 1, edit: 2 };

/** Nivel de grant mínimo para cada acción de un guest sobre un recurso; el resto, nunca. */
const GUEST_LEVEL: Partial<Record<Action, GrantLevel>> = {
  "project.read": "view",
  "task.read": "view",
  "resource.people": "view",
  "task.comment": "comment",
  "task.write": "edit",
  "project.write": "edit",
};

/** Recurso al que apunta la acción: una acción de proyecto con una tarea se evalúa sobre su
 * proyecto, para que un grant de tarea nunca dé acceso al proyecto (PRD §5.3). */
function targetOf(action: Action, resource: ResolvedResource): ResolvedResource {
  if (resource.kind === "task" && (action === "project.read" || action === "project.write")) {
    return { kind: "project", workspaceId: resource.workspaceId, projectId: resource.projectId };
  }
  return resource;
}

/** Acción de lectura del recurso: decide entre `NotFound` y `Forbidden`. */
function readActionOf(resource: ResolvedResource): Action | null {
  switch (resource.kind) {
    case "account":
      return null;
    case "workspace":
      return "workspace.read";
    case "project":
      return "project.read";
    case "task":
      return "task.read";
  }
}

export async function can(
  tx: Tx,
  actor: Actor,
  action: Action,
  requested: ResolvedResource,
): Promise<boolean> {
  if (actor.via === "system") return true;
  const resource = targetOf(action, requested);
  if (actor.via === "token") {
    const scope = TOKEN_SCOPE[action];
    if (scope === null || !actor.scopes.includes(scope)) return false;
  }

  if (resource.kind === "account") {
    // Una automatización actúa solo dentro de su workspace, nunca sobre la cuenta.
    if (actor.via === "automation") return false;
    if (action === "tokens.manage") return actor.via === "session";
    return action === "pomodoro.use";
  }
  if (action === "tokens.manage" || action === "pomodoro.use") return false;
  // Una automatización actúa con los permisos actuales de quien la creó, solo en su workspace.
  if (actor.via === "automation" && actor.workspaceId !== resource.workspaceId) return false;

  const [membership] = await tx
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, resource.workspaceId), eq(member.userId, actor.userId)));
  if (membership === undefined) return false;
  const role = membership.role as MemberRole;
  if (role !== "guest") return roleAllows(role, action);

  if (action === "workspace.read") return true;
  const needed = GUEST_LEVEL[action];
  if (needed === undefined || resource.kind === "workspace") return false;
  return guestAllows(tx, actor.userId, resource, needed);
}

/** PRD §5.3–5.4: grants sobre el proyecto, la tarea y su tarea padre; basta con que uno alcance. */
async function guestAllows(
  tx: Tx,
  userId: string,
  resource: Extract<ResolvedResource, { kind: "project" | "task" }>,
  needed: GrantLevel,
): Promise<boolean> {
  // Solo los grants que alcanzan al recurso: su proyecto y, si es una tarea, ella y su padre. Un
  // grant de tarea no da acceso al proyecto ni al tablero.
  const projectGrant = and(
    eq(grants.resourceType, "project"),
    eq(grants.resourceId, resource.projectId),
  );
  const taskIds =
    resource.kind === "task"
      ? [resource.taskId, ...(resource.parentTaskId === null ? [] : [resource.parentTaskId])]
      : [];
  const applicable =
    taskIds.length === 0
      ? projectGrant
      : or(projectGrant, and(eq(grants.resourceType, "task"), inArray(grants.resourceId, taskIds)));
  const rows = await tx
    .select({ level: grants.level })
    .from(grants)
    .where(
      and(eq(grants.userId, userId), eq(grants.workspaceId, resource.workspaceId), applicable),
    );
  return rows.some((grant) => LEVEL_RANK[grant.level as GrantLevel] >= LEVEL_RANK[needed]);
}

/**
 * Lanza si el actor no puede hacer la acción. Sin poder leer el recurso, `NotFound`, para no
 * revelar que existe; pudiendo leerlo, `Forbidden` (PRD §5.4).
 */
export async function authorize(
  tx: Tx,
  actor: Actor,
  action: Action,
  resource: ResolvedResource,
): Promise<void> {
  if (await can(tx, actor, action, resource)) return;
  const target = targetOf(action, resource);
  const read = readActionOf(target);
  const name = target.kind;
  if (
    read !== null &&
    read !== action &&
    !INVISIBLE_ACTIONS.has(action) &&
    (await can(tx, actor, read, target))
  ) {
    throw new Forbidden(name, action);
  }
  if (read === null) throw new Forbidden(name, action);
  throw new NotFound(name);
}
