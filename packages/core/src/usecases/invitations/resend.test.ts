import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session, statusOf, token } from "../../../test/invitations";
import { invitation } from "../../db/schema/auth";
import { Forbidden, NotFound } from "../../errors";
import { renameWorkspace } from "../workspaces/rename";
import { createInvitation } from "./create";
import { resendInvitation } from "./resend";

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

async function invited(fields: { email: string; role: string; grant?: unknown }) {
  const result = await createInvitation(db, { ...asAdmin(), ...fields });
  if (result.outcome !== "invited") throw new Error("se esperaba una invitación");
  return result.invitationId;
}

describe("auth.invite-resend-uses-current-data", () => {
  test("tras cambiar el rol, se reenvía la vigente con el rol nuevo; la antigua ya no vale", async () => {
    const old = await invited({ email: "rol@foco.test", role: "member" });
    const current = await invited({ email: "rol@foco.test", role: "admin" });
    await expect(resendInvitation(db, { ...asAdmin(), invitationId: old })).rejects.toBeInstanceOf(
      NotFound,
    );
    const result = await expectEmits(
      db,
      resendInvitation,
      { ...asAdmin(), invitationId: current },
      ["invitation.resent"],
    );
    expect(result.email.access).toEqual({ kind: "role", role: "admin" });
    expect(result.email.to).toBe("rol@foco.test");
  });

  test("tras cambiar el grant, se reenvía como guest y la fila lleva el grant nuevo", async () => {
    const grant = (level: string) => ({
      resourceType: "project",
      resourceId: world.resources.project,
      level,
    });
    const old = await invited({ email: "g@foco.test", role: "guest", grant: grant("view") });
    const current = await invited({ email: "g@foco.test", role: "guest", grant: grant("edit") });
    expect(await statusOf(db, old)).toBe("canceled");
    const result = await resendInvitation(db, { ...asAdmin(), invitationId: current });
    expect(result.email.access).toEqual({ kind: "guest" });
    const [row] = await db
      .select({ grant: invitation.grant })
      .from(invitation)
      .where(eq(invitation.id, current));
    expect(row?.grant).toEqual(grant("edit"));
  });

  test("con el nombre del workspace vigente, y renovando una caducada", async () => {
    const id = await invited({ email: "tarde@foco.test", role: "member" });
    await db
      .update(invitation)
      .set({ expiresAt: sql`now() - interval '1 day'` as unknown as Date })
      .where(eq(invitation.id, id));
    await renameWorkspace(db, { ...asAdmin(), name: "Foco renombrado" });
    const result = await resendInvitation(db, { ...asAdmin(), invitationId: id });
    expect(result.email.workspaceName).toBe("Foco renombrado");
    const [row] = await db
      .select({ live: sql<boolean>`${invitation.expiresAt} > now() + interval '6 days'` })
      .from(invitation)
      .where(eq(invitation.id, id));
    expect(row?.live).toBe(true);
  });
});

describe("reenviar una manipulada", () => {
  test("con el grant fuera de esquema, de otro workspace o ausente en un guest: 404", async () => {
    const valid = { resourceType: "project", resourceId: world.resources.project, level: "view" };
    for (const tampered of [
      { ...valid, level: "owner" },
      { ...valid, resourceId: world.spare.otrProject },
      null,
    ]) {
      const id = await invited({ email: "trampa@foco.test", role: "guest", grant: valid });
      await db.update(invitation).set({ grant: tampered }).where(eq(invitation.id, id));
      await expect(resendInvitation(db, { ...asAdmin(), invitationId: id })).rejects.toBeInstanceOf(
        NotFound,
      );
    }
  });
});

describe("quién reenvía", () => {
  test("member, ajenos y tokens no; ids ajenos o inventados, 404", async () => {
    const id = world.invitations.outsiderToFoc;
    await expect(
      resendInvitation(db, { ...asAdmin(), actor: session(world.people.member), invitationId: id }),
    ).rejects.toBeInstanceOf(Forbidden);
    for (const actor of [token(world.people.owner), { via: "system" as const }]) {
      await expect(
        resendInvitation(db, { ...asAdmin(), actor, invitationId: id }),
      ).rejects.toBeInstanceOf(Forbidden);
    }
    await expect(
      resendInvitation(db, {
        actor: session(world.people.outsider),
        workspaceId: world.workspaces.otr,
        invitationId: id,
      }),
    ).rejects.toBeInstanceOf(NotFound);
    for (const invitationId of ["nada", "0190a000-0000-7000-8000-00000000beef"]) {
      await expect(resendInvitation(db, { ...asAdmin(), invitationId })).rejects.toBeInstanceOf(
        NotFound,
      );
    }
  });
});
