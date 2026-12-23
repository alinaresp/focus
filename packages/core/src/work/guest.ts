// Si el actor entra a un workspace como guest: por su rol, no por los scopes de su token.
import { and, eq } from "drizzle-orm";
import type { Actor } from "../auth/can";
import type { Tx } from "../db/client";
import { member } from "../db/schema/auth";

export async function isGuest(tx: Tx, actor: Actor, workspaceId: string): Promise<boolean> {
  if (actor.via === "system") return false;
  const [row] = await tx
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, workspaceId), eq(member.userId, actor.userId)));
  return row?.role === "guest";
}
