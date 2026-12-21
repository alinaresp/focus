import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { footprint, newAccount, session, statusOf, token } from "../../../test/invitations";
import { invitation, member, user } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { Conflict, Forbidden, NotFound } from "../../errors";
import { acceptInvitation } from "./accept";
import { createInvitation } from "./create";

let db: TestDb | undefined;
let world: World;
const conn = () => db!;
beforeEach(async () => {
  await db?.close();
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db?.close();
});

/** Invitación pendiente a una cuenta nueva, como guest (con grant) o por rol. */
async function invite(
  options: { role?: "member" | "admin" | "guest"; resourceId?: string; level?: string } = {},
) {
  const account = await newAccount(conn());
  const role = options.role ?? "guest";
  const result = await createInvitation(conn(), {
    actor: session(world.people.owner),
    workspaceId: world.workspaces.foc,
    email: account.email,
    role,
    ...(role === "guest"
      ? {
          grant: {
            resourceType: "project",
            resourceId: options.resourceId ?? world.resources.project,
            level: options.level ?? "view",
          },
        }
      : {}),
  });
  if (result.outcome !== "invited") throw new Error("se esperaba una invitación");
  return { account, invitationId: result.invitationId };
}

const nothingFor = async (userId: string) =>
  expect(await footprint(conn(), world.workspaces.foc, userId)).toEqual({
    members: 0,
    grants: 0,
    events: 0,
  });

describe("aceptar", () => {
  test("crea membresía y grant, marca la invitación y emite, todo junto", async () => {
    const { account, invitationId } = await invite();
    const result = await expectEmits(
      conn(),
      acceptInvitation,
      { actor: session(account.id), invitationId },
      ["member.joined", "grant.created", "invitation.accepted"],
    );
    expect(result).toEqual({
      workspaceId: world.workspaces.foc,
      role: "guest",
      grant: { resourceType: "project", resourceId: world.resources.project },
    });
    expect(await statusOf(conn(), invitationId)).toBe("accepted");
    const [grant] = await conn()
      .select({ level: grants.level, grantedBy: grants.grantedBy })
      .from(grants)
      .where(eq(grants.userId, account.id));
    expect(grant).toEqual({ level: "view", grantedBy: world.people.owner });
  });

  test("si ya era miembro, conserva su rol y no se le suma grant", async () => {
    await conn()
      .insert(invitation)
      .values({
        organizationId: world.workspaces.foc,
        email: "admin@foco.test",
        role: "guest",
        status: "pending",
        expiresAt: sql`now() + interval '1 day'` as unknown as Date,
        inviterId: world.people.owner,
        grant: { resourceType: "project", resourceId: world.spare.focProject, level: "edit" },
      });
    const [row] = await conn()
      .select({ id: invitation.id })
      .from(invitation)
      .where(eq(invitation.email, "admin@foco.test"));
    const result = await expectEmits(
      conn(),
      acceptInvitation,
      { actor: session(world.people.admin), invitationId: row!.id },
      ["invitation.accepted"],
    );
    expect(result.role).toBe("admin");
    expect(await conn().$count(grants, eq(grants.userId, world.people.admin))).toBe(0);
  });

  test("un token nunca acepta por la persona", async () => {
    const { account, invitationId } = await invite();
    await expect(
      acceptInvitation(conn(), { actor: token(account.id), invitationId }),
    ).rejects.toBeInstanceOf(NotFound);
    await nothingFor(account.id);
  });
});

describe("auth.forged-invitation-id", () => {
  test("un id inventado o mal formado: «ya no es válida» y nada creado", async () => {
    const account = await newAccount(conn());
    for (const invitationId of ["0190a000-0000-7000-8000-00000000beef", "abc", "", "' OR 1=1"]) {
      await expect(
        acceptInvitation(conn(), { actor: session(account.id), invitationId }),
      ).rejects.toBeInstanceOf(NotFound);
    }
    await nothingFor(account.id);
  });

  test("el id de una invitación de otro workspace, para otro email: rechazado y nada creado", async () => {
    const [other] = await conn()
      .insert(invitation)
      .values({
        organizationId: world.workspaces.otr,
        email: "alguien@foco.test",
        role: "member",
        status: "pending",
        expiresAt: sql`now() + interval '1 day'` as unknown as Date,
        inviterId: world.people.outsider,
      })
      .returning({ id: invitation.id });
    const account = await newAccount(conn());
    await expect(
      acceptInvitation(conn(), { actor: session(account.id), invitationId: other!.id }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(await footprint(conn(), world.workspaces.otr, account.id)).toEqual({
      members: 0,
      grants: 0,
      events: 0,
    });
    expect(await statusOf(conn(), other!.id)).toBe("pending");
  });
});

describe("cuenta sin verificar", () => {
  test("no acepta aunque el email coincida", async () => {
    const { account, invitationId } = await invite();
    await conn().update(user).set({ emailVerified: false }).where(eq(user.id, account.id));
    await expect(
      acceptInvitation(conn(), { actor: session(account.id), invitationId }),
    ).rejects.toBeInstanceOf(Forbidden);
    await nothingFor(account.id);
  });
});

describe("auth.invitation-accepted-by-other-email", () => {
  test("con la sesión de otra cuenta se rechaza y la invitación sigue pendiente", async () => {
    const { invitationId } = await invite();
    const intruder = await newAccount(conn());
    for (const userId of [intruder.id, world.people.member]) {
      await expect(
        acceptInvitation(conn(), { actor: session(userId), invitationId }),
      ).rejects.toBeInstanceOf(Forbidden);
    }
    await nothingFor(intruder.id);
    expect(await statusOf(conn(), invitationId)).toBe("pending");
  });
});

describe("auth.expired-invitation-rejected", () => {
  test("caducada o cancelada: «ya no es válida» y nada creado", async () => {
    const expired = await invite();
    await conn()
      .update(invitation)
      .set({ expiresAt: sql`now() - interval '1 second'` as unknown as Date })
      .where(eq(invitation.id, expired.invitationId));
    const canceled = await invite();
    await conn()
      .update(invitation)
      .set({ status: "canceled" })
      .where(eq(invitation.id, canceled.invitationId));
    for (const { account, invitationId } of [expired, canceled]) {
      await expect(
        acceptInvitation(conn(), { actor: session(account.id), invitationId }),
      ).rejects.toBeInstanceOf(NotFound);
      await nothingFor(account.id);
    }
  });
});

describe("auth.accept-invitation-idempotent", () => {
  test("aceptar dos veces: una membresía, un grant; la segunda avisa de que ya se aceptó", async () => {
    const { account, invitationId } = await invite();
    await acceptInvitation(conn(), { actor: session(account.id), invitationId });
    await expect(
      acceptInvitation(conn(), { actor: session(account.id), invitationId }),
    ).rejects.toBeInstanceOf(Conflict);
    const trace = await footprint(conn(), world.workspaces.foc, account.id);
    expect({ members: trace.members, grants: trace.grants }).toEqual({ members: 1, grants: 1 });
  });
});

describe("auth.accept-invitation-partial-failure-safe", () => {
  // Fallos forzados desde la base, sin costuras en el código: tras crear la membresía, al escribir
  // el grant o el evento.
  for (const [where, ddl] of [
    ["al escribir el grant", "BEFORE INSERT ON grants"],
    ["al emitir el evento final", "BEFORE INSERT ON events"],
  ] as const) {
    test(`un fallo ${where} no deja nada; reintentar acepta bien`, async () => {
      const { account, invitationId } = await invite();
      await conn().execute(
        sql.raw(`CREATE FUNCTION test_fail() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF TG_TABLE_NAME = 'grants' OR NEW.type = 'invitation.accepted' THEN
              RAISE EXCEPTION 'fallo forzado';
            END IF;
            RETURN NEW;
          END $$`),
      );
      await conn().execute(
        sql.raw(`CREATE TRIGGER test_fail ${ddl} FOR EACH ROW EXECUTE FUNCTION test_fail()`),
      );
      await expect(
        acceptInvitation(conn(), { actor: session(account.id), invitationId }),
      ).rejects.toThrow();
      await nothingFor(account.id);
      expect(await statusOf(conn(), invitationId)).toBe("pending");
      const table = ddl.split(" ").at(-1);
      await conn().execute(sql.raw(`DROP TRIGGER test_fail ON ${table}`));
      await conn().execute(sql.raw("DROP FUNCTION test_fail()"));
      await acceptInvitation(conn(), { actor: session(account.id), invitationId });
      const trace = await footprint(conn(), world.workspaces.foc, account.id);
      expect({ members: trace.members, grants: trace.grants }).toEqual({ members: 1, grants: 1 });
    });
  }
});

describe("auth.accept-invitation-adds-grants", () => {
  test("dos invitaciones a recursos distintos: ambos grants; uno repetido sube de nivel", async () => {
    const first = await invite({ level: "view" });
    const email = first.account.email;
    const more = async (resourceType: "project" | "task", resourceId: string, level: string) => {
      const result = await createInvitation(conn(), {
        actor: session(world.people.admin),
        workspaceId: world.workspaces.foc,
        email,
        role: "guest",
        grant: { resourceType, resourceId, level },
      });
      if (result.outcome !== "invited") throw new Error("se esperaba una invitación");
      return result.invitationId;
    };
    const second = await more("task", world.resources.task, "comment");
    const actor = session(first.account.id);
    await acceptInvitation(conn(), { actor, invitationId: first.invitationId });
    await acceptInvitation(conn(), { actor, invitationId: second });
    const levels = async () =>
      Object.fromEntries(
        (
          await conn()
            .select({ type: grants.resourceType, level: grants.level })
            .from(grants)
            .where(eq(grants.userId, first.account.id))
        ).map((g) => [g.type, g.level]),
      );
    expect(await levels()).toEqual({ project: "view", task: "comment" });
    // Ya es guest: una invitación nueva al mismo proyecto suma el grant directamente.
    const direct = await createInvitation(conn(), {
      actor: session(world.people.admin),
      workspaceId: world.workspaces.foc,
      email,
      role: "guest",
      grant: { resourceType: "project", resourceId: world.resources.project, level: "edit" },
    });
    expect(direct.outcome).toBe("granted");
    expect(await levels()).toEqual({ project: "edit", task: "comment" });
    const memberships = await conn()
      .select({ role: member.role })
      .from(member)
      .where(
        and(eq(member.organizationId, world.workspaces.foc), eq(member.userId, first.account.id)),
      );
    expect(memberships).toEqual([{ role: "guest" }]);
  });
});

describe("auth.grant-json-tampering (al aceptar)", () => {
  test("un grant manipulado en la base se vuelve a validar: rechazado y nada creado", async () => {
    for (const grant of [
      { resourceType: "project", resourceId: world.resources.project, level: "owner" },
      { resourceType: "project", resourceId: world.resources.project, level: "view", x: 1 },
      { resourceType: "board", resourceId: world.resources.project, level: "view" },
      { resourceType: "project", resourceId: world.spare.otrProject, level: "edit" },
      {
        resourceType: "project",
        resourceId: "0190a000-0000-7000-8000-00000000dead",
        level: "view",
      },
      null,
    ]) {
      const { account, invitationId } = await invite();
      await conn().update(invitation).set({ grant }).where(eq(invitation.id, invitationId));
      await expect(
        acceptInvitation(conn(), { actor: session(account.id), invitationId }),
      ).rejects.toBeInstanceOf(NotFound);
      await nothingFor(account.id);
      expect(await statusOf(conn(), invitationId)).toBe("pending");
    }
  });
});
