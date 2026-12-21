import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session, token } from "../../../test/invitations";
import { Forbidden, NotFound } from "../../errors";
import { listMembers } from "./list";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

describe("can.member-sees-handles-not-emails", () => {
  test("un member ve nombre, handle y avatar; nunca emails, roles, grants ni invitaciones", async () => {
    const list = await listMembers(db, {
      actor: session(world.people.member),
      workspaceId: world.workspaces.foc,
    });
    expect(list.view).toBe("basic");
    expect(list.people).toHaveLength(6);
    for (const person of list.people) {
      expect(Object.keys(person).sort()).toEqual(["handle", "image", "name", "userId"]);
    }
    expect(JSON.stringify(list)).not.toContain("@foco.test");
    expect("invitations" in list).toBe(false);
  });

  test("un token, aunque sea del owner, ve la vista básica", async () => {
    const list = await listMembers(db, {
      actor: token(world.people.owner),
      workspaceId: world.workspaces.foc,
    });
    expect(list.view).toBe("basic");
  });

  test("owner y admin ven emails, roles, grants e invitaciones pendientes", async () => {
    for (const who of ["owner", "admin"] as const) {
      const list = await listMembers(db, {
        actor: session(world.people[who]),
        workspaceId: world.workspaces.foc,
      });
      if (list.view !== "manage") throw new Error("se esperaba la vista completa");
      const guest = list.people.find((p) => p.userId === world.people.guestView);
      expect(guest).toMatchObject({
        email: "guest_view@foco.test",
        role: "guest",
        grants: [{ resourceType: "project", resourceId: world.resources.project, level: "view" }],
      });
      expect(list.invitations).toEqual([
        expect.objectContaining({
          invitationId: world.invitations.outsiderToFoc,
          email: "outsider@foco.test",
          role: "member",
          expired: false,
        }),
      ]);
      expect(list.invitations[0]?.expiresAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    }
  });

  test("un guest no ve la lista; quien no es miembro, 404", async () => {
    await expect(
      listMembers(db, {
        actor: session(world.people.guestEdit),
        workspaceId: world.workspaces.foc,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      listMembers(db, { actor: session(world.people.outsider), workspaceId: world.workspaces.foc }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
