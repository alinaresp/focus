// Quién ve la opción de crear workspace (PRD §6.2, DP-01): la página /w/nuevo la consulta.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { token } from "../../../test/invitations";
import { user } from "../../db/schema/auth";
import { canCreateWorkspace } from "./can-create";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

const session = (userId: string) => ({ via: "session" as const, userId, activeWorkspaceId: null });

describe("workspace.create-and-land: quién puede crear", () => {
  test("una cuenta verificada de la lista permitida, sin distinguir mayúsculas", async () => {
    expect(
      await canCreateWorkspace(db, {
        actor: session(world.people.member),
        signupEmails: [" Member@Foco.test "],
      }),
    ).toEqual({ allowed: true });
  });

  test("fuera de la lista, sin verificar o con un token: no", async () => {
    expect(
      await canCreateWorkspace(db, { actor: session(world.people.member), signupEmails: [] }),
    ).toEqual({ allowed: false });
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, world.people.admin));
    expect(
      await canCreateWorkspace(db, {
        actor: session(world.people.admin),
        signupEmails: ["admin@foco.test"],
      }),
    ).toEqual({ allowed: false });
    expect(
      await canCreateWorkspace(db, {
        actor: token(world.people.owner),
        signupEmails: ["owner@foco.test"],
      }),
    ).toEqual({ allowed: false });
  });
});
