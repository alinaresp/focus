// El workspace de `X-Foco-Workspace` (TRD §9): por su clave, y solo si la cuenta es miembro, con el
// rol que sea. Solo dice sobre cuál actúa la petición: cada caso de uso autoriza lo suyo.
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { member, organization } from "../db/schema/auth";
import { NotFound } from "../errors";

export async function workspaceByKey(
  db: Db,
  input: { userId: string; key: string },
): Promise<string> {
  const [row] = await db
    .select({ id: organization.id })
    .from(organization)
    .innerJoin(member, eq(member.organizationId, organization.id))
    .where(and(eq(organization.key, input.key.toUpperCase()), eq(member.userId, input.userId)));
  if (row === undefined) throw new NotFound("workspace");
  return row.id;
}
