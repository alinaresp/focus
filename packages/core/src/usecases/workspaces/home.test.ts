// Inicio tras entrar (FLUJO, mapa de rutas): `/me` del workspace activo; un guest sin otra
// membresía, `/compartido`; sin ningún workspace, `/w/nuevo` si puede crearlo.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { token } from "../../../test/invitations";
import { eq, sql } from "drizzle-orm";
import { invitation, organization, user } from "../../db/schema/auth";
import { createInvitation } from "../invitations/create";
import { Forbidden } from "../../errors";
import { resolveHome } from "./home";

let db: TestDb;
let world: World;
let loner: string;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  const [row] = await db
    .insert(user)
    .values({ name: "Sola", email: "sola@foco.test", handle: "sola", emailVerified: true })
    .returning({ id: user.id });
  loner = row!.id;
});
afterAll(async () => {
  await db.close();
});

const session = (userId: string, activeWorkspaceId: string | null = null) => ({
  via: "session" as const,
  userId,
  activeWorkspaceId,
});

describe("workspace.create-and-land: inicio tras entrar", () => {
  test("con el activo entre sus membresías: ese, sin cambiarlo", async () => {
    expect(
      await resolveHome(db, {
        actor: session(world.people.member, world.workspaces.foc),
        signupEmails: [],
      }),
    ).toEqual({
      to: "workspace",
      workspace: { workspaceId: world.workspaces.foc, name: "Foco", key: "FOC", slug: "foco" },
      activate: false,
      seenActive: world.workspaces.foc,
    });
  });

  test("sin activo, o con uno ajeno: el primero de los suyos, y hay que activarlo", async () => {
    for (const active of [null, world.workspaces.otr]) {
      const home = await resolveHome(db, {
        actor: session(world.people.member, active),
        signupEmails: [],
      });
      expect(home).toMatchObject({
        to: "workspace",
        workspace: { workspaceId: world.workspaces.foc },
        activate: true,
        seenActive: active,
      });
    }
  });

  test("con la dirección de otro de los suyos, ese antes que el activo; si no lo es, el normal", async () => {
    const second = await db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ id: string }>(
        sql`INSERT INTO organization (name, slug, key) VALUES ('Segundo', 'segundo', 'SEG') RETURNING id`,
      );
      await tx.execute(sql`INSERT INTO member (organization_id, user_id, role)
                           VALUES (${rows[0]!.id}, ${world.people.owner}, 'owner'),
                                  (${rows[0]!.id}, ${world.people.member}, 'member')`);
      return rows[0]!.id;
    });
    const home = (slug: string) =>
      resolveHome(db, {
        actor: session(world.people.member, world.workspaces.foc),
        signupEmails: [],
        slug,
      });
    expect(await home("segundo")).toMatchObject({
      workspace: { workspaceId: second },
      activate: true,
      seenActive: world.workspaces.foc,
    });
    // Uno ajeno y uno que no existe contestan lo mismo.
    const [row] = await db
      .select({ slug: organization.slug })
      .from(organization)
      .where(eq(organization.id, world.workspaces.otr));
    for (const slug of [row!.slug, "no-existe"]) {
      expect(await home(slug)).toMatchObject({
        workspace: { workspaceId: world.workspaces.foc },
        activate: false,
      });
    }
    await db.delete(organization).where(eq(organization.id, second));
  });

  test("un guest sin otra membresía va a lo compartido, aunque pueda crear", async () => {
    expect(
      await resolveHome(db, {
        actor: session(world.people.guestView, world.workspaces.foc),
        signupEmails: ["guest_view@foco.test"],
      }),
    ).toEqual({ to: "shared", seenActive: world.workspaces.foc });
  });

  test("sin ningún workspace: crear uno si puede; si no, lo compartido", async () => {
    expect(
      await resolveHome(db, { actor: session(loner), signupEmails: ["SOLA@foco.test"] }),
    ).toEqual({ to: "create" });
    expect(await resolveHome(db, { actor: session(loner), signupEmails: [] })).toEqual({
      to: "shared",
      seenActive: null,
    });
  });

  test("se registró desde una invitación (sin poder crear): vuelve a la más reciente", async () => {
    const [row] = await db
      .insert(user)
      .values({
        name: "Invitada",
        email: "invitada@foco.test",
        handle: "invitada",
        emailVerified: true,
      })
      .returning({ id: user.id });
    const guest = row!.id;
    // Una de cada workspace (de un mismo workspace solo hay una pendiente por email).
    const invite = async (owner: string, workspaceId: string) => {
      const result = await createInvitation(db, {
        actor: session(owner),
        workspaceId,
        email: "Invitada@foco.test",
        role: "member",
      });
      if (result.outcome !== "invited") throw new Error("se esperaba una invitación");
      return result.invitationId;
    };
    const older = await invite(world.people.owner, world.workspaces.foc);
    await db
      .update(invitation)
      .set({ createdAt: sql`now() - interval '1 day'` })
      .where(eq(invitation.id, older));
    const newer = await invite(world.people.outsider, world.workspaces.otr);
    expect(await resolveHome(db, { actor: session(guest), signupEmails: [] })).toEqual({
      to: "invitation",
      invitationId: newer,
    });
    // Quien puede crear sigue yendo a crear; y sin invitaciones vigentes, a lo compartido.
    expect(
      await resolveHome(db, { actor: session(guest), signupEmails: ["invitada@foco.test"] }),
    ).toEqual({ to: "create" });
    await db
      .update(invitation)
      .set({ expiresAt: sql`now() - interval '1 minute'` })
      .where(eq(invitation.id, newer));
    expect(await resolveHome(db, { actor: session(guest), signupEmails: [] })).toEqual({
      to: "invitation",
      invitationId: older,
    });
    await db.update(invitation).set({ status: "canceled" }).where(eq(invitation.id, older));
    expect(await resolveHome(db, { actor: session(guest), signupEmails: [] })).toEqual({
      to: "shared",
      seenActive: null,
    });
    // Sin verificar, nunca (la sesión de verdad no existe, pero el caso de uso no lo supone).
    await db.update(invitation).set({ status: "pending" }).where(eq(invitation.id, older));
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, guest));
    expect(await resolveHome(db, { actor: session(guest), signupEmails: [] })).toEqual({
      to: "shared",
      seenActive: null,
    });
  });

  test("una invitación que aceptar rechazaría (recurso de otro workspace) no se elige", async () => {
    const [row] = await db
      .insert(user)
      .values({ name: "Gala", email: "gala@foco.test", handle: "gala", emailVerified: true })
      .returning({ id: user.id });
    const usable = await createInvitation(db, {
      actor: session(world.people.owner),
      workspaceId: world.workspaces.foc,
      email: "gala@foco.test",
      role: "member",
    });
    const broken = await createInvitation(db, {
      actor: session(world.people.outsider),
      workspaceId: world.workspaces.otr,
      email: "gala@foco.test",
      role: "guest",
      grant: { resourceType: "project", resourceId: world.spare.otrProject, level: "view" },
    });
    if (usable.outcome !== "invited" || broken.outcome !== "invited") throw new Error("invitar");
    await db
      .update(invitation)
      .set({ createdAt: sql`now() - interval '1 day'` })
      .where(eq(invitation.id, usable.invitationId));
    // La más reciente apunta ahora a un recurso de Foco: aceptarla fallaría.
    await db
      .update(invitation)
      .set({
        grant: { resourceType: "project", resourceId: world.resources.project, level: "view" },
      })
      .where(eq(invitation.id, broken.invitationId));
    expect(await resolveHome(db, { actor: session(row!.id), signupEmails: [] })).toEqual({
      to: "invitation",
      invitationId: usable.invitationId,
    });
    await db
      .update(invitation)
      .set({ status: "canceled" })
      .where(eq(invitation.id, usable.invitationId));
    expect(await resolveHome(db, { actor: session(row!.id), signupEmails: [] })).toEqual({
      to: "shared",
      seenActive: null,
    });
  });

  test("solo para la sesión web: un token o el sistema no tienen inicio", async () => {
    await expect(
      resolveHome(db, { actor: token(world.people.member), signupEmails: [] }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      resolveHome(db, { actor: { via: "system" }, signupEmails: [] }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
