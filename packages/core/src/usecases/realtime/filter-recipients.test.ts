// realtime.filterRecipients: a quién de los suscritos llega un evento y en qué forma (TRD §8).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import type { StoredEvent } from "../../events/outbox";
import { filterRecipients } from "./filter-recipients";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

const envelope = {
  id: "0190a000-0000-7000-8000-0000000000e1",
  seq: 7,
  createdAt: "2026-12-21T10:00:00.000000Z",
  projectId: null,
  boardId: null,
  taskId: null,
  actorClient: "web",
  clientLabel: null,
};
const inFoc = (event: Pick<StoredEvent, "type" | "payload">): StoredEvent =>
  ({
    ...envelope,
    ...event,
    workspaceId: world.workspaces.foc,
    actorId: world.people.owner,
  }) as StoredEvent;

const kinds = (outcomes: Map<string, { kind: string }>) =>
  Object.fromEntries(
    Object.entries(world.people).flatMap(([name, id]) => {
      const outcome = outcomes.get(id);
      return outcome === undefined ? [] : [[name, outcome.kind]];
    }),
  );

describe("canal del workspace", () => {
  test("llega a quien puede suscribirse; quien ya no puede pierde el canal", async () => {
    const event = inFoc({
      type: "member.joined",
      payload: { userId: world.people.member, role: "member" },
    });
    const outcomes = await filterRecipients(db, {
      event,
      channel: `ws:${world.workspaces.foc}`,
      userIds: Object.values(world.people),
    });
    expect(kinds(outcomes)).toEqual({
      owner: "event",
      admin: "event",
      member: "event",
      guestView: "lost",
      guestComment: "lost",
      guestEdit: "lost",
      outsider: "lost",
    });
    const sent = outcomes.get(world.people.member);
    expect(sent?.kind === "event" ? sent.event : null).toMatchObject({
      id: envelope.id,
      seq: 7,
      type: "member.joined",
      payload: { userId: world.people.member },
    });
  });

  test("invitaciones, grants y cambios de rol solo para quien gestiona personas (DP-06)", async () => {
    const events: Pick<StoredEvent, "type" | "payload">[] = [
      {
        type: "invitation.created",
        payload: {
          invitationId: world.invitations.outsiderToFoc,
          role: "member",
          grant: null,
          replacedIds: [],
        },
      },
      { type: "invitation.canceled", payload: { invitationId: world.invitations.outsiderToFoc } },
      {
        type: "grant.created",
        payload: {
          userId: world.people.guestEdit,
          resourceType: "project",
          resourceId: world.resources.project,
          level: "edit",
        },
      },
      {
        type: "member.role_changed",
        payload: { userId: world.people.member, from: "admin", to: "member" },
      },
      {
        type: "workspace.ownership_transferred",
        payload: { fromUserId: world.people.owner, toUserId: world.people.admin },
      },
    ];
    for (const event of events) {
      const outcomes = await filterRecipients(db, {
        event: inFoc(event),
        channel: `ws:${world.workspaces.foc}`,
        userIds: [world.people.owner, world.people.admin, world.people.member],
      });
      expect(kinds(outcomes)).toEqual({ owner: "event", admin: "event", member: "skip" });
    }
  });

  test("altas y bajas llegan a todos, pero el rol de otra persona solo a quien gestiona", async () => {
    for (const type of ["member.joined", "member.removed"] as const) {
      const outcomes = await filterRecipients(db, {
        event: inFoc({ type, payload: { userId: world.people.admin, role: "admin" } }),
        channel: `ws:${world.workspaces.foc}`,
        userIds: [world.people.owner, world.people.member],
      });
      const payloadOf = (id: string) => {
        const outcome = outcomes.get(id);
        return outcome?.kind === "event" ? outcome.event["payload"] : undefined;
      };
      expect(payloadOf(world.people.owner)).toEqual({ userId: world.people.admin, role: "admin" });
      expect(payloadOf(world.people.member)).toEqual({ userId: world.people.admin });
    }
  });

  test("un evento de otro workspace no pasa por este canal", async () => {
    const event = {
      ...inFoc({ type: "workspace.renamed", payload: { name: "Otro nombre" } }),
      workspaceId: world.workspaces.otr,
    } as StoredEvent;
    const outcomes = await filterRecipients(db, {
      event,
      channel: `ws:${world.workspaces.foc}`,
      userIds: [world.people.owner],
    });
    expect(kinds(outcomes)).toEqual({ owner: "skip" });
  });
});

describe("canal de la cuenta", () => {
  const deleted = (memberIds: string[]): StoredEvent =>
    ({
      ...envelope,
      workspaceId: null,
      actorId: world.people.owner,
      type: "workspace.deleted",
      payload: { workspaceId: world.workspaces.foc, key: "FOC", memberIds },
    }) as StoredEvent;

  test("workspace.deleted llega a cada exmiembro, sin la lista de miembros", async () => {
    const memberIds = [world.people.owner, world.people.member];
    const outcomes = await filterRecipients(db, {
      event: deleted(memberIds),
      channel: `user:${world.people.member}`,
      userIds: [world.people.member],
    });
    const sent = outcomes.get(world.people.member);
    expect(sent?.kind === "event" ? sent.event : null).toEqual({
      id: envelope.id,
      seq: 7,
      createdAt: envelope.createdAt,
      type: "workspace.deleted",
      workspaceId: world.workspaces.foc,
      key: "FOC",
    });
    expect(JSON.stringify(sent)).not.toContain(world.people.owner);
  });

  test("ni a quien no era miembro ni por el canal de otra cuenta", async () => {
    const outcomes = await filterRecipients(db, {
      event: deleted([world.people.owner]),
      channel: `user:${world.people.member}`,
      userIds: [world.people.member, world.people.outsider],
    });
    expect(kinds(outcomes)).toEqual({ member: "skip", outsider: "lost" });
  });
});
