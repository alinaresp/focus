// Si una invitación pendiente se puede aceptar por su forma: las comprobaciones que hace aceptar
// sobre la fila (rol, grant solo con guest y con su esquema, recurso del mismo workspace). La usan
// la página de la invitación y el inicio tras entrar, para no mostrar ni elegir una que aceptar
// rechazaría. Estado y caducidad los comprueba quien la lee.
import type { Tx } from "../db/client";
import { resolveGrantTarget } from "../auth/resolve";
import type { GrantLevel, GrantResourceType } from "../auth/roles";
import { grantSpec, invitationRole } from "../schemas/invitation";

export type InvitationAccess =
  | { kind: "role"; role: "admin" | "member" }
  | { kind: "guest"; resourceType: GrantResourceType; level: GrantLevel };

/** El acceso que da la invitación, o `null` si aceptarla la rechazaría (fila manipulada). */
export async function usableAccess(
  tx: Tx,
  row: { workspaceId: string; role: string | null; grant: unknown },
): Promise<InvitationAccess | null> {
  const role = invitationRole.safeParse(row.role ?? "member");
  if (!role.success || (role.data === "guest") !== (row.grant !== null)) return null;
  if (role.data !== "guest") return { kind: "role", role: role.data };
  const grant = grantSpec.safeParse(row.grant);
  if (!grant.success) return null;
  // Un recurso que ya no existe o de otro workspace: aceptar lo rechazaría.
  if ((await resolveGrantTarget(tx, grant.data)) !== row.workspaceId) return null;
  return { kind: "guest", resourceType: grant.data.resourceType, level: grant.data.level };
}
