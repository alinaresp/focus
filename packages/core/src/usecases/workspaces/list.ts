// Workspaces de la cuenta, para el selector (PRD §6.2.3) y `foco workspace list`: los de sus
// membresías, con su rol. Cualquier actor con cuenta; un token necesita `read`.
import { asc, eq } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import type { MemberRole } from "../../auth/roles";
import { member, organization } from "../../db/schema/auth";
import { Forbidden } from "../../errors";
import { readUseCase } from "../define";

export const listWorkspaces = readUseCase(
  "workspaces.list",
  async (
    tx,
    input: { actor: Actor },
  ): Promise<
    { workspaceId: string; name: string; key: string; slug: string; role: MemberRole }[]
  > => {
    const { actor } = input;
    if (actor.via !== "session" && actor.via !== "token") {
      throw new Forbidden("account", "workspace.read");
    }
    if (actor.via === "token" && !actor.scopes.includes("read")) {
      throw new Forbidden("account", "workspace.read");
    }
    const rows = await tx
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
      .orderBy(asc(organization.name));
    return rows.map((row) => ({ ...row, role: row.role as MemberRole }));
  },
);
