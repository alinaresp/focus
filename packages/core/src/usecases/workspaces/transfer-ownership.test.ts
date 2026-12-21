import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { createTestDb, pgFailure, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { member, organization } from "../../db/schema/auth";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { transferOwnership } from "./transfer-ownership";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.execute(sql`DELETE FROM organization`);
  await db.execute(sql`DELETE FROM "user"`);
  world = await createWorld(db);
});

const session = (userId: string) => ({ via: "session" as const, userId, activeWorkspaceId: null });
const roleOf = async (userId: string) =>
  (
    await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, world.workspaces.foc), eq(member.userId, userId)))
  )[0]?.role;

describe("transferir la propiedad", () => {
  test("el owner pasa a admin y el admin a owner, con evento", async () => {
    await expectEmits(
      db,
      transferOwnership,
      {
        actor: session(world.people.owner),
        workspaceId: world.workspaces.foc,
        toUserId: world.people.admin,
        confirmKey: "FOC",
      },
      ["workspace.ownership_transferred"],
    );
    expect(await roleOf(world.people.owner)).toBe("admin");
    expect(await roleOf(world.people.admin)).toBe("owner");
  });

  test("sin la clave, no", async () => {
    await expect(
      transferOwnership(db, {
        actor: session(world.people.owner),
        workspaceId: world.workspaces.foc,
        toUserId: world.people.admin,
        confirmKey: "OTR",
      }),
    ).rejects.toBeInstanceOf(Invalid);
    expect(await roleOf(world.people.owner)).toBe("owner");
  });
});

describe("auth.transfer-only-to-admin", () => {
  test("a un member, a un guest o a sí mismo: rechazado (no es admin)", async () => {
    for (const to of [world.people.member, world.people.guestView, world.people.owner]) {
      await expect(
        transferOwnership(db, {
          actor: session(world.people.owner),
          workspaceId: world.workspaces.foc,
          toUserId: to,
          confirmKey: "FOC",
        }),
      ).rejects.toBeInstanceOf(Invalid);
    }
    expect(await roleOf(world.people.owner)).toBe("owner");
  });

  test("a quien no es del workspace o a un id mal formado: 404, como si no existiera", async () => {
    for (const to of [world.people.outsider, crypto.randomUUID(), "no-es-un-uuid", ""]) {
      await expect(
        transferOwnership(db, {
          actor: session(world.people.owner),
          workspaceId: world.workspaces.foc,
          toUserId: to,
          confirmKey: "FOC",
        }),
      ).rejects.toBeInstanceOf(NotFound);
    }
    expect(await roleOf(world.people.owner)).toBe("owner");
  });

  test("solo el owner transfiere: un admin lo ve (Forbidden), un ajeno no (NotFound)", async () => {
    await expect(
      transferOwnership(db, {
        actor: session(world.people.admin),
        workspaceId: world.workspaces.foc,
        toUserId: world.people.admin,
        confirmKey: "FOC",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      transferOwnership(db, {
        actor: session(world.people.outsider),
        workspaceId: world.workspaces.foc,
        toUserId: world.people.outsider,
        confirmKey: "FOC",
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});

describe("auth.single-owner", () => {
  test("la base impide un segundo owner", async () => {
    const failure = await pgFailure(() =>
      db
        .update(member)
        .set({ role: "owner" })
        .where(
          and(
            eq(member.organizationId, world.workspaces.foc),
            eq(member.userId, world.people.admin),
          ),
        ),
    );
    expect(failure?.constraint).toBe("member_single_owner");
  });

  test("la base impide quedarse sin owner: degradarlo, quitarlo o que abandone", async () => {
    const owner = and(
      eq(member.organizationId, world.workspaces.foc),
      eq(member.userId, world.people.owner),
    );
    for (const attempt of [
      () => db.update(member).set({ role: "admin" }).where(owner),
      () => db.delete(member).where(owner),
      () =>
        db.transaction(async (tx) => {
          await tx.delete(member).where(owner);
          await tx.insert(member).values({
            organizationId: world.workspaces.foc,
            userId: world.people.owner,
            role: "member",
          });
        }),
    ]) {
      const failure = await pgFailure(attempt);
      expect(failure?.constraint).toBe("member_owner_required");
    }
    expect(await roleOf(world.people.owner)).toBe("owner");
  });

  test("la base impide crear un workspace sin owner; con su owner en la misma transacción, sí", async () => {
    const alone = await pgFailure(() =>
      db.insert(organization).values({ name: "Sin owner", slug: "sin-owner", key: "SOW" }),
    );
    expect(alone?.constraint).toBe("organization_owner_required");
    const withAdmin = await pgFailure(() =>
      db.transaction(async (tx) => {
        const [ws] = await tx
          .insert(organization)
          .values({ name: "Solo admin", slug: "solo-admin", key: "SAD" })
          .returning({ id: organization.id });
        await tx
          .insert(member)
          .values({ organizationId: ws!.id, userId: world.people.admin, role: "admin" });
      }),
    );
    expect(withAdmin?.constraint).toBe("organization_owner_required");
    await db.transaction(async (tx) => {
      const [ws] = await tx
        .insert(organization)
        .values({ name: "Con owner", slug: "con-owner", key: "COW" })
        .returning({ id: organization.id });
      await tx
        .insert(member)
        .values({ organizationId: ws!.id, userId: world.people.admin, role: "owner" });
    });
    expect(await db.$count(organization, eq(organization.key, "COW"))).toBe(1);
    expect(await db.$count(organization, eq(organization.key, "SOW"))).toBe(0);
  });

  test("borrar el workspace entero sí se lleva al owner (la cascada no cuenta)", async () => {
    await db.execute(sql`DELETE FROM organization WHERE id = ${world.workspaces.otr}`);
    expect(await db.$count(member, eq(member.organizationId, world.workspaces.otr))).toBe(0);
  });

  test("dos transferencias seguidas del mismo owner: la segunda ya no es suya", async () => {
    await transferOwnership(db, {
      actor: session(world.people.owner),
      workspaceId: world.workspaces.foc,
      toUserId: world.people.admin,
      confirmKey: "FOC",
    });
    await expect(
      transferOwnership(db, {
        actor: session(world.people.owner),
        workspaceId: world.workspaces.foc,
        toUserId: world.people.admin,
        confirmKey: "FOC",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
