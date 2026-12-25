import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { newAccount, session, statusOf, token } from "../../../test/invitations";
import { member, user } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { acceptInvitation } from "../invitations/accept";
import { createInvitation } from "../invitations/create";
import { removeMember } from "./remove";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

const asAdmin = () => ({ actor: session(world.people.admin), workspaceId: world.workspaces.foc });
const grantsOf = (userId: string) =>
  db
    .select({ resourceId: grants.resourceId, level: grants.level })
    .from(grants)
    .where(eq(grants.userId, userId));

describe("auth.remove-member-deletes-grants", () => {
  test("quitar a un guest borra sus grants; reinvitado, no recupera los antiguos", async () => {
    const guest = world.people.guestEdit;
    expect(await grantsOf(guest)).toHaveLength(1);
    await expectEmits(db, removeMember, { ...asAdmin(), userId: guest }, ["member.removed"]);
    expect(await grantsOf(guest)).toHaveLength(0);
    expect(
      await db.$count(
        member,
        and(eq(member.organizationId, world.workspaces.foc), eq(member.userId, guest)),
      ),
    ).toBe(0);

    const result = await createInvitation(db, {
      ...asAdmin(),
      email: "guest_edit@foco.test",
      role: "guest",
      grant: { resourceType: "project", resourceId: world.spare.focProject, level: "view" },
    });
    if (result.outcome !== "invited") throw new Error("se esperaba una invitación");
    await acceptInvitation(db, { actor: session(guest), invitationId: result.invitationId });
    expect(await grantsOf(guest)).toEqual([{ resourceId: world.spare.focProject, level: "view" }]);
  });
});

describe("quitar cancela sus invitaciones pendientes", () => {
  test("un enlace anterior no le devuelve el acceso", async () => {
    const email = "doble_enlace@foco.test";
    const [account] = await db
      .insert(user)
      .values({ name: "Doble", email, handle: "doble_enlace", emailVerified: true })
      .returning({ id: user.id });
    const invite = async (resourceType: "project" | "task", resourceId: string) => {
      const result = await createInvitation(db, {
        ...asAdmin(),
        email,
        role: "guest",
        grant: { resourceType, resourceId, level: "view" },
      });
      if (result.outcome !== "invited") throw new Error("se esperaba una invitación");
      return result.invitationId;
    };
    const first = await invite("project", world.resources.project);
    const second = await invite("task", world.resources.task);
    await acceptInvitation(db, { actor: session(account!.id), invitationId: first });
    await expectEmits(db, removeMember, { ...asAdmin(), userId: account!.id }, [
      "invitation.canceled",
      "member.removed",
    ]);
    expect(await statusOf(db, second)).toBe("canceled");
    await expect(
      acceptInvitation(db, { actor: session(account!.id), invitationId: second }),
    ).rejects.toBeInstanceOf(NotFound);
    expect(await grantsOf(account!.id)).toHaveLength(0);
  });
});

describe("adv.invite.removed-inviter-comes-back", () => {
  test("un admin quitado no vuelve por la invitación que mandó a su otro email", async () => {
    const admin = await newAccount(db, "admin_saliente");
    const spare = await newAccount(db, "admin_otro_email");
    await db
      .insert(member)
      .values({ organizationId: world.workspaces.foc, userId: admin.id, role: "admin" });
    const mine = await createInvitation(db, {
      actor: session(admin.id),
      workspaceId: world.workspaces.foc,
      email: spare.email,
      role: "admin",
    });
    const others = await createInvitation(db, {
      ...asAdmin(),
      email: "de_otro_admin@foco.test",
      role: "member",
    });
    if (mine.outcome !== "invited" || others.outcome !== "invited") {
      throw new Error("se esperaba una invitación");
    }
    await expectEmits(db, removeMember, { ...asAdmin(), userId: admin.id }, [
      "invitation.canceled",
      "member.removed",
    ]);
    expect(await statusOf(db, mine.invitationId)).toBe("canceled");
    await expect(
      acceptInvitation(db, { actor: session(spare.id), invitationId: mine.invitationId }),
    ).rejects.toBeInstanceOf(NotFound);
    // Las que envió otra persona siguen.
    expect(await statusOf(db, others.invitationId)).toBe("pending");
  });
});

describe("quién quita a quién", () => {
  test("al owner no se le quita; member, ajenos y tokens no quitan; ids raros, 404", async () => {
    await expect(
      removeMember(db, { ...asAdmin(), userId: world.people.owner }),
    ).rejects.toBeInstanceOf(Invalid);
    await expect(
      removeMember(db, {
        ...asAdmin(),
        actor: session(world.people.member),
        userId: world.people.guestView,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      removeMember(db, {
        ...asAdmin(),
        actor: token(world.people.owner),
        userId: world.people.guestView,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      removeMember(db, {
        actor: session(world.people.outsider),
        workspaceId: world.workspaces.foc,
        userId: world.people.guestView,
      }),
    ).rejects.toBeInstanceOf(NotFound);
    for (const userId of [world.people.outsider, "nadie", "0190a000-0000-7000-8000-00000000beef"]) {
      await expect(removeMember(db, { ...asAdmin(), userId })).rejects.toBeInstanceOf(NotFound);
    }
    await expect(
      removeMember(db, { ...asAdmin(), workspaceId: "no-es-uuid", userId: world.people.member }),
    ).rejects.toBeInstanceOf(NotFound);
    // Un owner de otro workspace no quita gente de Foco aunque mande el id de Foco.
    await expect(
      removeMember(db, {
        actor: session(world.people.outsider),
        workspaceId: world.workspaces.otr,
        userId: world.people.member,
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
