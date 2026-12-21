// Ajustes de un workspace por su dirección (FLUJO §5): qué puede hacer cada rol, decidido por can().
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { token } from "../../../test/invitations";
import { Forbidden, NotFound } from "../../errors";
import { workspaceSettings } from "./settings";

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

describe("can.member-sees-handles-not-emails: ajustes según el rol", () => {
  test("el owner puede todo; el admin, gestionar sin borrar ni transferir", async () => {
    expect(
      await workspaceSettings(db, { actor: session(world.people.owner), slug: "foco" }),
    ).toEqual({
      workspaceId: world.workspaces.foc,
      name: "Foco",
      key: "FOC",
      slug: "foco",
      role: "owner",
      allowed: { rename: true, manageMembers: true, delete: true, transfer: true },
      seenActive: null,
    });
    expect(
      (await workspaceSettings(db, { actor: session(world.people.admin), slug: "foco" })).allowed,
    ).toEqual({ rename: true, manageMembers: true, delete: false, transfer: false });
  });

  test("un member solo ve: ninguna acción", async () => {
    const settings = await workspaceSettings(db, {
      actor: session(world.people.member),
      slug: "foco",
    });
    expect(settings.role).toBe("member");
    expect(settings.allowed).toEqual({
      rename: false,
      manageMembers: false,
      delete: false,
      transfer: false,
    });
  });

  test("un token nunca administra, aunque sea del owner", async () => {
    expect(
      (await workspaceSettings(db, { actor: token(world.people.owner), slug: "foco" })).allowed,
    ).toEqual({ rename: false, manageMembers: false, delete: false, transfer: false });
  });

  test("un guest no ve los ajustes; uno de fuera o una dirección inexistente, 404", async () => {
    await expect(
      workspaceSettings(db, { actor: session(world.people.guestView), slug: "foco" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      workspaceSettings(db, { actor: session(world.people.outsider), slug: "foco" }),
    ).rejects.toBeInstanceOf(NotFound);
    for (const slug of ["no-existe", "foco\u0000", "FOCO", "foco/../otro", ""]) {
      await expect(
        workspaceSettings(db, { actor: session(world.people.owner), slug }),
      ).rejects.toBeInstanceOf(NotFound);
    }
  });
});
