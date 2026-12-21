// Resolución de recursos desde la base (TRD §6): `can()` nunca recibe un workspace deducido de lo
// que manda el cliente. Proyectos y tareas se resuelven igual cuando existan sus tablas (F1).
import { eq } from "drizzle-orm";
import type { Tx } from "../db/client";
import { organization } from "../db/schema/auth";
import { NotFound } from "../errors";
import type { ResolvedResource } from "./can";

export async function resolveWorkspace(
  tx: Tx,
  workspaceId: string,
): Promise<Extract<ResolvedResource, { kind: "workspace" }>> {
  const [row] = await tx
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.id, workspaceId));
  if (row === undefined) throw new NotFound("workspace");
  return { kind: "workspace", workspaceId: row.id };
}
