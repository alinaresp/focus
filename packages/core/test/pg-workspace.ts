// Un workspace mínimo en Postgres real para las carreras: una owner, un proyecto y lo que cada test
// añada con test/work.ts.
import { member, organization, user } from "../src/db/schema/auth";
import type { createPgTestDb } from "./pg";
import { addProject } from "./work";

type PgDb = Awaited<ReturnType<typeof createPgTestDb>>;

export async function pgWorkspace(db: PgDb, key: string) {
  const [owner] = await db
    .insert(user)
    .values({
      name: "jefa",
      email: `jefa-${key.toLowerCase()}@foco.test`,
      handle: `jefa_${key.toLowerCase()}`,
      emailVerified: true,
    })
    .returning({ id: user.id });
  const workspaceId = await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(organization)
      .values({ name: key, slug: key.toLowerCase(), key })
      .returning({ id: organization.id });
    await tx.insert(member).values({ organizationId: ws!.id, userId: owner!.id, role: "owner" });
    return ws!.id;
  });
  const projectId = await addProject(db, { workspaceId });
  return { ownerId: owner!.id, workspaceId, projectId };
}
