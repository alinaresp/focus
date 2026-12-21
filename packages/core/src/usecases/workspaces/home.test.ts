// Inicio tras entrar (FLUJO, mapa de rutas): `/me` del workspace activo; un guest sin otra
// membresía, `/compartido`; sin ningún workspace, `/w/nuevo` si puede crearlo.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { token } from "../../../test/invitations";
import { user } from "../../db/schema/auth";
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

  test("un guest sin otra membresía va a lo compartido, aunque pueda crear", async () => {
    expect(
      await resolveHome(db, {
        actor: session(world.people.guestView, world.workspaces.foc),
        signupEmails: ["guest_view@foco.test"],
      }),
    ).toEqual({ to: "shared" });
  });

  test("sin ningún workspace: crear uno si puede; si no, lo compartido", async () => {
    expect(
      await resolveHome(db, { actor: session(loner), signupEmails: ["SOLA@foco.test"] }),
    ).toEqual({ to: "create" });
    expect(await resolveHome(db, { actor: session(loner), signupEmails: [] })).toEqual({
      to: "shared",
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
