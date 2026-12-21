import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session, statusOf, token } from "../../../test/invitations";
import { Forbidden, NotFound } from "../../errors";
import { acceptInvitation } from "./accept";
import { cancelInvitation } from "./cancel";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

describe("cancelar una invitación", () => {
  test("solo owner y admin del workspace; después el enlace ya no vale", async () => {
    const invitationId = world.invitations.outsiderToFoc;
    const foc = world.workspaces.foc;
    await expect(
      cancelInvitation(db, { actor: session(world.people.member), workspaceId: foc, invitationId }),
    ).rejects.toBeInstanceOf(Forbidden);
    for (const actor of [token(world.people.owner), { via: "system" as const }]) {
      await expect(
        cancelInvitation(db, { actor, workspaceId: foc, invitationId }),
      ).rejects.toBeInstanceOf(Forbidden);
    }
    // Desde otro workspace, aunque se sea su owner, la invitación de Foco no existe.
    await expect(
      cancelInvitation(db, {
        actor: session(world.people.outsider),
        workspaceId: world.workspaces.otr,
        invitationId,
      }),
    ).rejects.toBeInstanceOf(NotFound);
    expect(await statusOf(db, invitationId)).toBe("pending");

    await expectEmits(
      db,
      cancelInvitation,
      { actor: session(world.people.owner), workspaceId: foc, invitationId },
      ["invitation.canceled"],
    );
    expect(await statusOf(db, invitationId)).toBe("canceled");
    await expect(
      cancelInvitation(db, { actor: session(world.people.owner), workspaceId: foc, invitationId }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      acceptInvitation(db, { actor: session(world.people.outsider), invitationId }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
