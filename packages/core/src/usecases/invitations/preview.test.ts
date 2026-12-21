import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { newAccount, session, token } from "../../../test/invitations";
import { invitation } from "../../db/schema/auth";
import { removeMember } from "../members/remove";
import { acceptInvitation } from "./accept";
import { createInvitation } from "./create";
import { previewInvitation } from "./preview";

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

async function invite(role: "member" | "admin" | "guest" = "member") {
  const account = await newAccount(conn());
  const result = await createInvitation(conn(), {
    actor: session(world.people.owner),
    workspaceId: world.workspaces.foc,
    email: account.email,
    role,
    ...(role === "guest"
      ? {
          grant: { resourceType: "project", resourceId: world.resources.project, level: "comment" },
        }
      : {}),
  });
  if (result.outcome !== "invited") throw new Error("se esperaba una invitación");
  return { account, invitationId: result.invitationId };
}

const preview = (actor: Parameters<typeof previewInvitation>[1]["actor"], invitationId: string) =>
  previewInvitation(conn(), { actor, invitationId });

describe("invitations.preview", () => {
  test("sin sesión: quién invita, a qué workspace, con qué rol y para qué email", async () => {
    const { account, invitationId } = await invite("admin");
    const result = await preview(null, invitationId);
    expect(result).toMatchObject({
      state: "open",
      viewer: "anonymous",
      email: account.email,
      access: { kind: "role", role: "admin" },
    });
    if (result.state !== "open") throw new Error("abierta");
    expect(result.workspaceName.length).toBeGreaterThan(0);
    expect(result.inviterName.length).toBeGreaterThan(0);
  });

  test("con la sesión del email invitado puede aceptar; un guest ve su acceso al recurso", async () => {
    const { account, invitationId } = await invite("guest");
    expect(await preview(session(account.id), invitationId)).toMatchObject({
      state: "open",
      viewer: "invitee",
      access: { kind: "guest", resourceType: "project", level: "comment" },
    });
  });

  test("auth.invitation-accepted-by-other-email: otra cuenta solo sabe que es para otra", async () => {
    const { invitationId } = await invite();
    const other = await newAccount(conn(), "otra");
    expect(await preview(session(other.id), invitationId)).toEqual({ state: "otherAccount" });
    // Ni siquiera el owner que invitó ve los datos con su sesión: no es su invitación.
    expect(await preview(session(world.people.owner), invitationId)).toEqual({
      state: "otherAccount",
    });
  });

  test("cancelada, caducada o inventada: «ya no es válida», con o sin sesión", async () => {
    const { account, invitationId } = await invite();
    const { invitationId: expiredId } = await invite();
    await conn()
      .update(invitation)
      .set({ status: "canceled" })
      .where(eq(invitation.id, invitationId));
    await conn()
      .update(invitation)
      .set({ expiresAt: sql`now() - interval '1 minute'` })
      .where(eq(invitation.id, expiredId));
    for (const id of [
      invitationId,
      expiredId,
      "0190a000-0000-7000-8000-000000000000",
      "no-es-un-uuid",
      "",
    ]) {
      expect(await preview(null, id)).toEqual({ state: "invalid" });
      expect(await preview(session(account.id), id)).toEqual({ state: "invalid" });
    }
  });

  test("aceptada: quien la aceptó lo ve; cualquier otro, «ya no es válida»", async () => {
    const { account, invitationId } = await invite();
    await acceptInvitation(conn(), { actor: session(account.id), invitationId });
    expect(await preview(session(account.id), invitationId)).toMatchObject({
      state: "accepted",
      workspaceId: world.workspaces.foc,
      guest: false,
    });
    expect(await preview(null, invitationId)).toEqual({ state: "invalid" });
    const other = await newAccount(conn(), "otra");
    expect(await preview(session(other.id), invitationId)).toEqual({ state: "invalid" });
    // Si después lo quitan del workspace, el enlace ya no dice que es de él (ni su nombre actual).
    await removeMember(conn(), {
      actor: session(world.people.owner),
      workspaceId: world.workspaces.foc,
      userId: account.id,
    });
    expect(await preview(session(account.id), invitationId)).toEqual({ state: "invalid" });
  });

  test("aceptada como guest: lo dice, para llevarlo a lo compartido y no a Mis tareas", async () => {
    const { account, invitationId } = await invite("guest");
    await acceptInvitation(conn(), { actor: session(account.id), invitationId });
    expect(await preview(session(account.id), invitationId)).toMatchObject({
      state: "accepted",
      guest: true,
    });
  });

  test("un token nunca ve una invitación", async () => {
    const { account, invitationId } = await invite();
    expect(await preview(token(account.id), invitationId)).toEqual({ state: "invalid" });
  });

  test("auth.grant-json-tampering: una fila manipulada no se muestra", async () => {
    const { invitationId } = await invite("guest");
    await conn()
      .update(invitation)
      .set({
        grant: { resourceType: "project", resourceId: world.resources.project, level: "own" },
      })
      .where(eq(invitation.id, invitationId));
    expect(await preview(null, invitationId)).toEqual({ state: "invalid" });
    // Un campo de más tampoco pasa (esquema estricto).
    const { invitationId: extraId } = await invite("guest");
    await conn()
      .update(invitation)
      .set({
        grant: {
          resourceType: "project",
          resourceId: world.resources.project,
          level: "view",
          role: "owner",
        },
      })
      .where(eq(invitation.id, extraId));
    expect(await preview(null, extraId)).toEqual({ state: "invalid" });
    // Un recurso de otro workspace, o uno que no existe: aceptar lo rechazaría, así que tampoco.
    for (const resourceId of [world.spare.otrProject, "0190a000-0000-7000-8000-0000000000aa"]) {
      const { invitationId: movedId } = await invite("guest");
      await conn()
        .update(invitation)
        .set({ grant: { resourceType: "project", resourceId, level: "view" } })
        .where(eq(invitation.id, movedId));
      expect(await preview(null, movedId)).toEqual({ state: "invalid" });
    }
  });
});
