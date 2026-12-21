import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { organization } from "../../db/schema/auth";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { renameWorkspace } from "./rename";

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

describe("renombrar workspace", () => {
  test("owner y admin renombran; la clave y el slug no cambian", async () => {
    for (const who of ["owner", "admin"] as const) {
      await expectEmits(
        db,
        renameWorkspace,
        {
          actor: session(world.people[who]),
          workspaceId: world.workspaces.foc,
          name: `Por ${who}`,
        },
        ["workspace.renamed"],
      );
    }
    const [row] = await db
      .select()
      .from(organization)
      .where(eq(organization.id, world.workspaces.foc));
    expect(row).toMatchObject({ name: "Por admin", key: "FOC", slug: "foco" });
  });

  test("un member no puede (lo ve: Forbidden); un ajeno no lo ve (NotFound)", async () => {
    await expect(
      renameWorkspace(db, {
        actor: session(world.people.member),
        workspaceId: world.workspaces.foc,
        name: "X",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      renameWorkspace(db, {
        actor: session(world.people.outsider),
        workspaceId: world.workspaces.foc,
        name: "X",
      }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      renameWorkspace(db, {
        actor: session(world.people.owner),
        workspaceId: crypto.randomUUID(),
        name: "X",
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  test("nombre inválido", async () => {
    await expect(
      renameWorkspace(db, {
        actor: session(world.people.owner),
        workspaceId: world.workspaces.foc,
        name: " ",
      }),
    ).rejects.toBeInstanceOf(Invalid);
  });
});
