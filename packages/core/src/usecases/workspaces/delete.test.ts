import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { member, organization } from "../../db/schema/auth";
import { eventOutbox, events } from "../../db/schema/events";
import { Forbidden, Invalid, NotFound } from "../../errors";
import { renameWorkspace } from "./rename";
import { deleteWorkspace } from "./delete";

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

describe("borrar workspace: permisos y confirmación", () => {
  test("solo el owner; admin lo ve (Forbidden), un ajeno no (NotFound)", async () => {
    await expect(
      deleteWorkspace(db, {
        actor: session(world.people.admin),
        workspaceId: world.workspaces.foc,
        confirmKey: "FOC",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      deleteWorkspace(db, {
        actor: session(world.people.outsider),
        workspaceId: world.workspaces.foc,
        confirmKey: "FOC",
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  test("sin la clave correcta no se borra", async () => {
    for (const confirmKey of ["", "OTR", "FO"]) {
      await expect(
        deleteWorkspace(db, {
          actor: session(world.people.owner),
          workspaceId: world.workspaces.foc,
          confirmKey,
        }),
      ).rejects.toBeInstanceOf(Invalid);
    }
    expect(await db.$count(organization, eq(organization.id, world.workspaces.foc))).toBe(1);
  });

  test("ni con token ni con una automatización del owner", async () => {
    const token = {
      via: "token" as const,
      userId: world.people.owner,
      activeWorkspaceId: world.workspaces.foc,
      scopes: ["read", "write"] as const,
      tokenId: crypto.randomUUID(),
      client: "cli" as const,
    };
    const automation = {
      via: "automation" as const,
      userId: world.people.owner,
      workspaceId: world.workspaces.foc,
      automationId: crypto.randomUUID(),
    };
    for (const actor of [token, automation]) {
      await expect(
        deleteWorkspace(db, { actor, workspaceId: world.workspaces.foc, confirmKey: "FOC" }),
      ).rejects.toThrow();
    }
    expect(await db.$count(organization, eq(organization.id, world.workspaces.foc))).toBe(1);
  });
});

describe("events.workspace-deleted-survives-cascade", () => {
  test("se van sus eventos, miembros y grants; queda solo workspace.deleted, sin workspace", async () => {
    await renameWorkspace(db, {
      actor: session(world.people.owner),
      workspaceId: world.workspaces.foc,
      name: "Con historial",
    });
    expect(await db.$count(events, eq(events.workspaceId, world.workspaces.foc))).toBeGreaterThan(
      0,
    );
    const memberIds = (
      await db
        .select({ id: member.userId })
        .from(member)
        .where(eq(member.organizationId, world.workspaces.foc))
    ).map((m) => m.id);

    await expectEmits(
      db,
      deleteWorkspace,
      {
        actor: session(world.people.owner),
        workspaceId: world.workspaces.foc,
        confirmKey: " foc ",
      },
      ["workspace.deleted"],
    );

    expect(await db.$count(events, eq(events.workspaceId, world.workspaces.foc))).toBe(0);
    expect(await db.$count(member, eq(member.organizationId, world.workspaces.foc))).toBe(0);
    const grantsLeft = await db.execute(
      sql`SELECT count(*)::int AS n FROM grants WHERE workspace_id = ${world.workspaces.foc}`,
    );
    expect((grantsLeft.rows as [{ n: number }])[0].n).toBe(0);
    const [deleted] = await db
      .select()
      .from(events)
      .where(
        sql`${events.type} = 'workspace.deleted' AND ${events.payload}->>'workspaceId' = ${world.workspaces.foc}`,
      );
    expect(deleted?.workspaceId).toBeNull();
    expect(deleted?.payload).toEqual({
      workspaceId: world.workspaces.foc,
      key: "FOC",
      memberIds: expect.any(Array),
    });
    expect([...(deleted?.payload as { memberIds: string[] }).memberIds].sort()).toEqual(
      [...memberIds].sort(),
    );
    expect(await db.$count(eventOutbox, eq(eventOutbox.eventId, deleted!.id))).toBe(1);
    // OTR sigue intacto.
    expect(await db.$count(organization, eq(organization.id, world.workspaces.otr))).toBe(1);
  });
});
