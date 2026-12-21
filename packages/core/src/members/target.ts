// Membresía sobre la que actúa una gestión de personas (quitar, cambiar rol), bloqueada hasta el
// final de la transacción. El owner nunca es objetivo: su rol solo cambia por transferencia (DP-11).
import { and, eq } from "drizzle-orm";
import { type MemberRole, memberRole } from "../auth/roles";
import type { Tx } from "../db/client";
import { member } from "../db/schema/auth";
import { Invalid, NotFound } from "../errors";
import { uuidOrNull } from "../schemas/id";

export async function lockManagedMember(
  tx: Tx,
  workspaceId: string,
  rawUserId: string,
): Promise<{ userId: string; role: Exclude<MemberRole, "owner"> }> {
  const userId = uuidOrNull(rawUserId);
  if (userId === null) throw new NotFound("member");
  const [row] = await tx
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, workspaceId), eq(member.userId, userId)))
    .for("update");
  if (row === undefined) throw new NotFound("member");
  const role = memberRole.parse(row.role);
  if (role === "owner") throw new Invalid("target_is_owner", ["userId"]);
  return { userId, role };
}
