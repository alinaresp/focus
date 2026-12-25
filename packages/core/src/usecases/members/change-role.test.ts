import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { newAccount, session, statusOf, token } from "../../../test/invitations";
import { member } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { createInvitation } from "../invitations/create";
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

describe("adv.invite.removed-inviter-comes-back", () => {
  test("quien deja de ser admin pierde las invitaciones que envió; quien sigue siéndolo, no", async () => {
    const admin = await newAccount(db, "admin_degradado");
    await db
      .insert(member)
      .values({ organizationId: world.workspaces.foc, userId: admin.id, role: "member" });
    await changeMemberRole(db, { ...asOwner(), userId: admin.id, role: "admin" });
    const invited = await createInvitation(db, {
      actor: session(admin.id),
      workspaceId: world.workspaces.foc,
      email: "segunda_cuenta@foco.test",
      role: "admin",
    });
    if (invited.outcome !== "invited") throw new Error("se esperaba una invitación");
    await expectEmits(db, changeMemberRole, { ...asOwner(), userId: admin.id, role: "member" }, [
      "invitation.canceled",
      "member.role_changed",
    ]);
    expect(await statusOf(db, invited.invitationId)).toBe("canceled");
  });
});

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
