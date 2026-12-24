// Entrega con la compuerta (TRD §8): lo que `core` decide y el envío van en la misma época abierta.
// Si la compuerta se cierra mientras se decide (se perdió LISTEN), se vuelve a decidir con el estado
// de después: un admin degradado entretanto no recibe lo que ya solo ve quien gestiona personas.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import type { StoredEvent } from "@foco/core";
import type { ServerMessage } from "@foco/core/realtime-protocol";
import { createTestDb, type TestDb } from "../../../packages/core/test/db";
import { createWorld, type World } from "../../../packages/core/test/fixtures/world";
import { member } from "../../../packages/core/src/db/schema/auth";
import { deliver } from "./delivery";
import { createHub, type Socket } from "./hub";
import { newLimits } from "./limits";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

function fakeSocket(userId: string, channel: string) {
  const sent: ServerMessage[] = [];
  const ws = {
    data: {
      credentialId: crypto.randomUUID(),
      userId,
      scopes: null,
      awaitingAuth: null,
      ip: "local",
      expiresAtMs: Number.MAX_SAFE_INTEGER,
      channels: new Set([channel]),
      viewing: new Set(),
      expiry: null,
      queue: Promise.resolve(),
      missed: false,
      held: [],
      limits: newLimits(0),
    },
    send: (raw: string) => {
      sent.push(JSON.parse(raw) as ServerMessage);
      return raw.length;
    },
    close: () => undefined,
  } as unknown as Socket;
  return { ws, sent };
}

test("si la compuerta se cierra mientras se decide, se vuelve a decidir tras reabrirse", async () => {
  const channel = `ws:${world.workspaces.foc}`;
  const hub = createHub(() => undefined);
  const admin = fakeSocket(world.people.admin, channel);
  hub.add(admin.ws);
  hub.subscribe(admin.ws, channel);
  const event = {
    id: "0190a000-0000-7000-8000-0000000000f1",
    seq: 1,
    createdAt: "2026-12-21T10:00:00.000000Z",
    type: "invitation.created",
    workspaceId: world.workspaces.foc,
    projectId: null,
    boardId: null,
    taskId: null,
    actorId: world.people.owner,
    actorClient: "web",
    clientLabel: null,
    payload: {
      invitationId: world.invitations.outsiderToFoc,
      role: "member",
      grant: null,
      replacedIds: [],
    },
  } as StoredEvent;

  // Primera época: `core` decide con el admin aún admin, pero la compuerta se cierra (época 99)
  // antes de enviar. En la segunda, ya degradado, la invitación no es para él.
  let opened = 0;
  await deliver(
    {
      db,
      hub,
      gateOpen: async () => {
        opened++;
        if (opened === 2) {
          await db
            .update(member)
            .set({ role: "member" })
            .where(
              and(
                eq(member.organizationId, world.workspaces.foc),
                eq(member.userId, world.people.admin),
              ),
            );
        }
        return opened;
      },
      epoch: () => (opened === 1 ? 99 : opened),
    },
    event,
  );
  expect(opened).toBe(2);
  expect(admin.sent).toEqual([]);
});
