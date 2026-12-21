import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { session } from "../../../test/invitations";
import { createPgTestDb, waitForBackend } from "../../../test/pg";
import { member, organization, user } from "../../db/schema/auth";
import { Forbidden } from "../../errors";
import { changeMemberRole } from "../members/change-role";
import { renameWorkspace } from "./rename";

// Renombrar autoriza tras bloquear el workspace: una degradación que llega antes se respeta.
let db: Awaited<ReturnType<typeof createPgTestDb>>;
beforeAll(async () => {
  db = await createPgTestDb();
});
afterAll(async () => {
  await db.close();
});

test("un admin degradado mientras renombra ya no renombra", async () => {
  const [owner, admin] = await db
    .insert(user)
    .values(
      ["jefa", "segunda"].map((handle) => ({
        name: handle,
        email: `${handle}@foco.test`,
        handle,
        emailVerified: true,
      })),
    )
    .returning({ id: user.id });
  const workspaceId = await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(organization)
      .values({ name: "Antes", slug: "antes", key: "ANT" })
      .returning({ id: organization.id });
    await tx.insert(member).values([
      { organizationId: ws!.id, userId: owner!.id, role: "owner" },
      { organizationId: ws!.id, userId: admin!.id, role: "admin" },
    ]);
    return ws!.id;
  });
  await db.execute(sql`CREATE FUNCTION test_slow_member() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.3); RETURN NEW; END $$`);
  await db.execute(sql`CREATE TRIGGER test_slow_member BEFORE UPDATE ON member
    FOR EACH ROW EXECUTE FUNCTION test_slow_member()`);
  try {
    const demotion = changeMemberRole(db, {
      actor: session(owner!.id),
      workspaceId,
      userId: admin!.id,
      role: "member",
    });
    await waitForBackend(db, "PgSleep");
    const rename = renameWorkspace(db, { actor: session(admin!.id), workspaceId, name: "Después" });
    await demotion;
    await expect(rename).rejects.toBeInstanceOf(Forbidden);
  } finally {
    await db.execute(sql`DROP TRIGGER test_slow_member ON member`);
    await db.execute(sql`DROP FUNCTION test_slow_member()`);
  }
  const [row] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, workspaceId));
  expect(row?.name).toBe("Antes");
});
