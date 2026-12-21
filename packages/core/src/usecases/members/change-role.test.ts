import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session, token } from "../../../test/invitations";
import { member } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { changeMemberRole } from "./change-role";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

const asOwner = () => ({ actor: session(world.people.owner), workspaceId: world.workspaces.foc });
const roleOf = async (userId: string) =>
  (
    await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, world.workspaces.foc), eq(member.userId, userId)))
  )[0]?.role;

describe("cambiar rol", () => {
  test("owner y admin cambian roles; quien deja de ser guest pierde sus grants", async () => {
    const guest = world.people.guestComment;
    await expectEmits(db, changeMemberRole, { ...asOwner(), userId: guest, role: "member" }, [
      "member.role_changed",
    ]);
    expect(await roleOf(guest)).toBe("member");
    expect(await db.$count(grants, eq(grants.userId, guest))).toBe(0);
    // De vuelta a guest no reaparecen.
    await changeMemberRole(db, {
      ...asOwner(),
      actor: session(world.people.admin),
      userId: guest,
      role: "guest",
    });
    expect(await roleOf(guest)).toBe("guest");
    expect(await db.$count(grants, eq(grants.userId, guest))).toBe(0);
  });

  test("el owner no cambia por aquí, ni nadie pasa a owner", async () => {
    for (const [userId, role, reason] of [
      [world.people.owner, "admin", "target_is_owner"],
      [world.people.member, "owner", "role_invalid"],
      [world.people.member, "jefe", "role_invalid"],
      [world.people.admin, "admin", "role_unchanged"],
    ] as const) {
      const failure = await changeMemberRole(db, { ...asOwner(), userId, role }).catch(
        (e: unknown) => e,
      );
      expect(failure).toBeInstanceOf(Invalid);
      expect((failure as Invalid).reason).toBe(reason);
    }
    expect(await roleOf(world.people.owner)).toBe("owner");
  });

  test("member, ajenos y tokens no cambian roles", async () => {
    const input = { ...asOwner(), userId: world.people.guestView, role: "member" };
    await expect(
      changeMemberRole(db, { ...input, actor: session(world.people.member) }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      changeMemberRole(db, { ...input, actor: token(world.people.owner) }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      changeMemberRole(db, { ...input, actor: session(world.people.outsider) }),
    ).rejects.toBeInstanceOf(NotFound);
    expect(await roleOf(world.people.guestView)).toBe("guest");
  });
});
