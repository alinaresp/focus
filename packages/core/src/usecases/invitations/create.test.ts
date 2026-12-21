import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { newAccount, session, statusOf, token } from "../../../test/invitations";
import { invitation, member } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { Conflict, Forbidden, Invalid, NotFound } from "../../errors";
import { createInvitation } from "./create";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

const byOwner = () => ({ actor: session(world.people.owner), workspaceId: world.workspaces.foc });

describe("invitar por rol", () => {
  test("owner y admin invitan; el email sale con los datos de la invitación", async () => {
    const result = await expectEmits(
      db,
      createInvitation,
      { ...byOwner(), actor: session(world.people.admin), email: " Ana@Foco.TEST ", role: "admin" },
      ["invitation.created"],
    );
    expect(result.outcome).toBe("invited");
    if (result.outcome !== "invited") return;
    expect(result.email).toEqual({
      invitationId: result.invitationId,
      to: "ana@foco.test",
      inviterName: "admin",
      workspaceName: "Foco",
      access: { kind: "role", role: "admin" },
      expiresInDays: 7,
    });
    const [row] = await db
      .select({
        status: invitation.status,
        role: invitation.role,
        grant: invitation.grant,
        days: sql<number>`round(extract(epoch FROM ${invitation.expiresAt} - now()) / 86400)::int`,
      })
      .from(invitation)
      .where(eq(invitation.id, result.invitationId));
    expect(row).toEqual({ status: "pending", role: "admin", grant: null, days: 7 });
  });

  test("member, guest, ajenos y tokens no invitan", async () => {
    const input = { workspaceId: world.workspaces.foc, email: "x@foco.test", role: "member" };
    await expect(
      createInvitation(db, { ...input, actor: session(world.people.member) }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      createInvitation(db, { ...input, actor: session(world.people.outsider) }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      createInvitation(db, { ...input, actor: token(world.people.owner) }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  test("email, rol y grant se validan", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ email: "no-es-email", role: "member" }, "email_invalid"],
      [{ email: "x@foco.test", role: "owner" }, "role_invalid"],
      [{ email: "x@foco.test", role: "guest" }, "grant_invalid"],
      [
        {
          email: "x@foco.test",
          role: "member",
          grant: { resourceType: "project", resourceId: world.resources.project, level: "view" },
        },
        "grant_only_guest",
      ],
    ];
    for (const [fields, reason] of cases) {
      const failure = await createInvitation(db, {
        ...byOwner(),
        email: "",
        role: "",
        ...fields,
      }).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(Invalid);
      expect((failure as Invalid).reason).toBe(reason);
    }
  });

  test("a quien ya es miembro no se le invita", async () => {
    await expect(
      createInvitation(db, { ...byOwner(), email: "member@foco.test", role: "admin" }),
    ).rejects.toBeInstanceOf(Conflict);
  });

  test("volver a invitar al mismo email sustituye la pendiente", async () => {
    const first = await createInvitation(db, {
      ...byOwner(),
      email: "repe@foco.test",
      role: "member",
    });
    const second = await createInvitation(db, {
      ...byOwner(),
      email: "repe@foco.test",
      role: "admin",
    });
    if (first.outcome !== "invited" || second.outcome !== "invited") throw new Error("invited");
    expect(await statusOf(db, first.invitationId)).toBe("canceled");
    expect(await statusOf(db, second.invitationId)).toBe("pending");
    const pending = await db
      .select({ id: invitation.id })
      .from(invitation)
      .where(and(eq(invitation.email, "repe@foco.test"), eq(invitation.status, "pending")));
    expect(pending).toHaveLength(1);
  });
});

describe("invitaciones caducadas al volver a invitar", () => {
  test("se cancelan también: reenviar no puede resucitar la sustituida", async () => {
    const email = "caducada@foco.test";
    const old = await createInvitation(db, { ...byOwner(), email, role: "admin" });
    if (old.outcome !== "invited") throw new Error("invited");
    await db
      .update(invitation)
      .set({ expiresAt: sql`now() - interval '1 day'` as unknown as Date })
      .where(eq(invitation.id, old.invitationId));
    // Una de guest no choca con una por rol ya caducada: la sustituye.
    const guest = await createInvitation(db, {
      ...byOwner(),
      email,
      role: "guest",
      grant: { resourceType: "project", resourceId: world.resources.project, level: "view" },
    });
    expect(guest.outcome).toBe("invited");
    expect(await statusOf(db, old.invitationId)).toBe("canceled");
  });
});

describe("auth.grant-json-tampering (al invitar)", () => {
  const guest = (grant: unknown) => ({
    ...byOwner(),
    email: "cliente@foco.test",
    role: "guest",
    grant,
  });

  test("un grant fuera de esquema se rechaza", async () => {
    for (const grant of [
      { resourceType: "project", resourceId: world.resources.project, level: "admin" },
      { resourceType: "workspace", resourceId: world.resources.project, level: "view" },
      { resourceType: "project", resourceId: "no-uuid", level: "view" },
      { resourceType: "project", resourceId: world.resources.project, level: "view", extra: 1 },
      "project",
      null,
    ]) {
      const failure = await createInvitation(db, guest(grant)).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(Invalid);
    }
  });

  test("un recurso de otro workspace, o que no existe, no es visible: 404", async () => {
    for (const resourceId of [world.spare.otrProject, "0190a000-0000-7000-8000-00000000dead"]) {
      await expect(
        createInvitation(db, guest({ resourceType: "project", resourceId, level: "view" })),
      ).rejects.toBeInstanceOf(NotFound);
    }
    const rows = await db
      .select({ id: invitation.id })
      .from(invitation)
      .where(eq(invitation.email, "cliente@foco.test"));
    expect(rows).toHaveLength(0);
  });
});

describe("invitar como guest a un recurso", () => {
  test("a un guest del workspace se le suma el grant sin invitación", async () => {
    const result = await expectEmits(
      db,
      createInvitation,
      {
        ...byOwner(),
        email: "guest_view@foco.test",
        role: "guest",
        grant: { resourceType: "project", resourceId: world.spare.focProject, level: "comment" },
      },
      ["grant.created"],
    );
    expect(result).toEqual({ outcome: "granted", userId: world.people.guestView });
    const rows = await db
      .select({ resourceId: grants.resourceId, level: grants.level })
      .from(grants)
      .where(eq(grants.userId, world.people.guestView));
    expect(rows).toHaveLength(2);
    await expect(
      createInvitation(db, {
        ...byOwner(),
        email: "guest_view@foco.test",
        role: "guest",
        grant: { resourceType: "project", resourceId: world.spare.focProject, level: "view" },
      }),
    ).rejects.toBeInstanceOf(Conflict);
  });

  test("el grant directo sustituye la invitación pendiente a ese recurso", async () => {
    const email = "guest_comment@foco.test";
    const pending = await createInvitation(db, {
      ...byOwner(),
      email: "otra_cuenta@foco.test",
      role: "member",
    });
    expect(pending.outcome).toBe("invited");
    // Una invitación de guest a ese recurso, creada antes de que fuera guest.
    const [old] = await db
      .insert(invitation)
      .values({
        organizationId: world.workspaces.foc,
        email,
        role: "guest",
        status: "pending",
        expiresAt: sql`now() + interval '7 days'` as unknown as Date,
        inviterId: world.people.owner,
        grant: { resourceType: "project", resourceId: world.spare.focProject, level: "edit" },
      })
      .returning({ id: invitation.id });
    const result = await createInvitation(db, {
      ...byOwner(),
      email,
      role: "guest",
      grant: {
        resourceType: "project",
        resourceId: world.spare.focProject.toUpperCase(),
        level: "view",
      },
    });
    expect(result.outcome).toBe("granted");
    expect(await statusOf(db, old!.id)).toBe("canceled");
    const [row] = await db
      .select({ level: grants.level, resourceId: grants.resourceId })
      .from(grants)
      .where(and(eq(grants.userId, world.people.guestComment), eq(grants.resourceType, "project")));
    expect(row).toEqual({ level: "view", resourceId: world.spare.focProject });
  });

  test("la misma invitación con el id del recurso en mayúsculas sustituye a la anterior", async () => {
    const email = "mayus@foco.test";
    const grantWith = (resourceId: string, level: string) => ({
      ...byOwner(),
      email,
      role: "guest",
      grant: { resourceType: "project", resourceId, level },
    });
    const first = await createInvitation(db, grantWith(world.resources.project, "edit"));
    const second = await createInvitation(
      db,
      grantWith(world.resources.project.toUpperCase(), "view"),
    );
    if (first.outcome !== "invited" || second.outcome !== "invited") throw new Error("invited");
    expect(await statusOf(db, first.invitationId)).toBe("canceled");
  });

  test("a owner, admin o member no: ya ven el recurso", async () => {
    await expect(
      createInvitation(db, {
        ...byOwner(),
        email: "member@foco.test",
        role: "guest",
        grant: { resourceType: "project", resourceId: world.resources.project, level: "view" },
      }),
    ).rejects.toBeInstanceOf(Conflict);
    const [row] = await db
      .select({ role: member.role })
      .from(member)
      .where(eq(member.userId, world.people.member));
    expect(row?.role).toBe("member");
  });

  test("dos recursos distintos conviven; con una invitación por rol pendiente, choca", async () => {
    const { email } = { email: "dos@foco.test" };
    const grantOn = (resourceType: "project" | "task", resourceId: string) => ({
      ...byOwner(),
      email,
      role: "guest",
      grant: { resourceType, resourceId, level: "view" },
    });
    await createInvitation(db, grantOn("project", world.resources.project));
    await createInvitation(db, grantOn("task", world.resources.task));
    const pending = await db
      .select({ id: invitation.id })
      .from(invitation)
      .where(and(eq(invitation.email, email), eq(invitation.status, "pending")));
    expect(pending).toHaveLength(2);
    const other = await newAccount(db);
    await createInvitation(db, { ...byOwner(), email: other.email, role: "member" });
    await expect(
      createInvitation(db, { ...grantOn("project", world.resources.project), email: other.email }),
    ).rejects.toBeInstanceOf(Conflict);
  });
});
