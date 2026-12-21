import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { createPgTestDb } from "../../../test/pg";
import { member, organization, user } from "../../db/schema/auth";
import { transferOwnership } from "./transfer-ownership";

// auth.single-owner con conexiones de verdad: transferencias simultáneas acaban con un solo owner.
let db: Awaited<ReturnType<typeof createPgTestDb>>;
beforeAll(async () => {
  db = await createPgTestDb();
});
afterAll(async () => {
  await db.close();
});

test("transferencias simultáneas a dos admins: exactamente un owner", async () => {
  const people = await db
    .insert(user)
    .values(
      ["dueno", "adm_a", "adm_b"].map((handle) => ({
        name: handle,
        email: `${handle}@foco.test`,
        handle,
        emailVerified: true,
      })),
    )
    .returning({ id: user.id });
  const [owner, adminA, adminB] = people.map((p) => p.id) as [string, string, string];
  for (let round = 0; round < 5; round++) {
    const workspaceId = await db.transaction(async (tx) => {
      const [ws] = await tx
        .insert(organization)
        .values({ name: `R${round}`, slug: `r${round}`, key: `R${"ABCDE"[round]}` })
        .returning({ id: organization.id });
      await tx.insert(member).values([
        { organizationId: ws!.id, userId: owner, role: "owner" },
        { organizationId: ws!.id, userId: adminA, role: "admin" },
        { organizationId: ws!.id, userId: adminB, role: "admin" },
      ]);
      return ws!.id;
    });
    const actor = { via: "session" as const, userId: owner, activeWorkspaceId: null };
    const results = await Promise.allSettled(
      [adminA, adminB].map((toUserId) =>
        transferOwnership(db, { actor, workspaceId, toUserId, confirmKey: `R${"ABCDE"[round]}` }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const owners = await db
      .select({ userId: member.userId })
      .from(member)
      .where(and(eq(member.organizationId, workspaceId), eq(member.role, "owner")));
    expect(owners).toHaveLength(1);
    expect(owners[0]!.userId).not.toBe(owner);
  }
});
