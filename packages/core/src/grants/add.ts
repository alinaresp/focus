// Sumar un grant a un guest (PRD §5.6, D9): nunca borra los que ya tenga. Si ya tenía uno sobre el
// mismo recurso, se queda el nivel más alto. Lo usan aceptar una invitación y crear una con grant
// para quien ya es guest.
import { and, eq } from "drizzle-orm";
import type { GrantLevel } from "../auth/roles";
import type { Tx } from "../db/client";
import { grants } from "../db/schema/grants";
import type { GrantSpec } from "../schemas/invitation";

const LEVEL_RANK: Record<GrantLevel, number> = { view: 0, comment: 1, edit: 2 };

/** Devuelve el nivel que queda y si cambió algo (para emitir `grant.created` solo entonces). */
export async function addGrant(
  tx: Tx,
  input: { userId: string; workspaceId: string; grant: GrantSpec; grantedBy: string },
): Promise<{ level: GrantLevel; changed: boolean }> {
  const { grant } = input;
  const inserted = await tx
    .insert(grants)
    .values({
      userId: input.userId,
      workspaceId: input.workspaceId,
      resourceType: grant.resourceType,
      resourceId: grant.resourceId,
      level: grant.level,
      grantedBy: input.grantedBy,
    })
    .onConflictDoNothing({ target: [grants.userId, grants.resourceType, grants.resourceId] })
    .returning({ id: grants.id });
  if (inserted.length > 0) return { level: grant.level, changed: true };
  const sameResource = and(
    eq(grants.userId, input.userId),
    eq(grants.resourceType, grant.resourceType),
    eq(grants.resourceId, grant.resourceId),
  );
  const [current] = await tx
    .select({ level: grants.level })
    .from(grants)
    .where(sameResource)
    .for("update");
  const currentLevel = (current?.level ?? "view") as GrantLevel;
  if (LEVEL_RANK[grant.level] <= LEVEL_RANK[currentLevel]) {
    return { level: currentLevel, changed: false };
  }
  await tx
    .update(grants)
    .set({ level: grant.level, grantedBy: input.grantedBy })
    .where(sameResource);
  return { level: grant.level, changed: true };
}
