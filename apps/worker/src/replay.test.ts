// Puesta al día al reconectar, contra Postgres real y con sockets de verdad (TRD §8, D23).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { deleteWorkspace, moveTask, updateTask } from "@foco/core";
import { addBoard, addProject, addTask } from "../../../packages/core/test/work";
import { emit } from "../../../packages/core/src/events/emit";
import { type Client, connect, setUp } from "../test/support";

let s: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
  s = await setUp({ listen: true });
  await s.listening();
});
afterAll(async () => {
  await s.tearDown();
});

const settle = () => Bun.sleep(300);
const eventsOf = (client: Client) =>
  client.messages.flatMap((m) => (m.t === "event" ? [m.event] : []));
const resyncs = (client: Client) => client.messages.filter((m) => m.t === "resync").length;

async function board(key: string, email: string) {
  const owner = await s.account(email);
  const ws = await s.workspace(key, owner.id, []);
  const projectId = await addProject(s.db, { workspaceId: ws });
  const { boardId, columns } = await addBoard(s.db, { workspaceId: ws, projectId });
  const task = await addTask(s.db, {
    workspaceId: ws,
    boardId,
    columnId: columns.not_started,
    title: "Una",
  });
  const rename = (title: string) =>
    updateTask(s.db, { actor: owner.actor, taskId: task.id, changes: { title } });
  return { owner, ws, projectId, boardId, columns, task, rename, channel: `board:${boardId}` };
}

test("ws.reconnect-without-cursor-resyncs: sin haber recibido nada, recarga", async () => {
  const b = await board("SIN", "ana@foco.test");
  const first = await connect(s.url, b.owner.cookies);
  await first.sub(b.channel);
  first.close();
  await first.closed;
  await moveTask(s.db, {
    actor: b.owner.actor,
    taskId: b.task.id,
    columnId: b.columns.active,
  });
  await settle();
  const again = await connect(s.url, b.owner.cookies);
  await again.sub(b.channel);
  await again.waitFor((m) => m.t === "resync" && m.channel === b.channel);
  expect(eventsOf(again)).toEqual([]);
  again.close();
});

test("ws.reconnect-out-of-order-commit: el confirmado tarde con `seq` menor llega al reconectar", async () => {
  const b = await board("ORD", "bea@foco.test");
  const client = await connect(s.url, b.owner.cookies);
  await client.sub(b.channel);
  // La primera transacción toma su `seq` y se queda abierta; la segunda se confirma antes.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let emitted!: (event: { id: string; seq: number }) => void;
  const slow = new Promise<{ id: string; seq: number }>((resolve) => (emitted = resolve));
  const late = s.db.transaction(async (tx) => {
    emitted(
      await emit(tx, {
        type: "board.renamed",
        workspaceId: b.ws,
        projectId: b.projectId,
        boardId: b.boardId,
        actor: { userId: b.owner.id, client: "web" },
        payload: { name: "Tarde" },
      }),
    );
    await held;
  });
  const first = await slow;
  await b.rename("Dos");
  await client.waitFor((m) => m.t === "event");
  const [last] = eventsOf(client);
  expect(last!.seq).toBeGreaterThan(first.seq);
  client.close();
  await client.closed;
  release();
  await late;
  await b.rename("Tres");
  await settle();

  const again = await connect(s.url, b.owner.cookies);
  again.send({ t: "sub", channel: b.channel, since: last!.id, sinceAt: last!.createdAt });
  await again.waitFor((m) => m.t === "event" && m.event["type"] === "task.updated");
  await settle();
  // Los dos, una vez cada uno, y sin repetir el que ya tenía ni recargar.
  const got = eventsOf(again);
  expect(got.map((event) => event.type)).toEqual(["board.renamed", "task.updated"]);
  expect(got[0]!.id).toBe(first.id);
  // `subscribed` cierra la puesta al día: no llega antes que lo pendiente.
  const kinds = again.messages.map((m) => m.t).filter((t) => t === "event" || t === "subscribed");
  expect(kinds).toEqual(["event", "event", "subscribed"]);
  expect(resyncs(again)).toBe(0);
  again.close();
});

test("ws.since-replay-abuse: en bucle, `resync` y después límite de tasa", async () => {
  const b = await board("BUC", "carla@foco.test");
  const [old] = (
    (await s.db.execute(sql`
      INSERT INTO events (workspace_id, project_id, board_id, type, actor_id, actor_client, payload,
                          created_at)
      VALUES (${b.ws}, ${b.projectId}, ${b.boardId}, 'board.renamed', ${b.owner.id}, 'web',
              '{"name":"Viejo"}', now() - interval '30 days') RETURNING id`)) as unknown as {
      rows: { id: string }[];
    }
  ).rows;
  await settle();
  const client = await connect(s.url, b.owner.cookies);
  for (let i = 0; i < 60; i++) client.send({ t: "sub", channel: b.channel, since: old!.id });
  await client.waitFor((m) => m.t === "error" && m.code === "rate_limited");
  await settle();
  expect(resyncs(client)).toBeGreaterThan(0);
  expect(resyncs(client)).toBeLessThan(30);
  expect(eventsOf(client)).toEqual([]);
  client.close();
});

test("realtime.workspace-deleted-replayed-on-reconnect", async () => {
  const owner = await s.account("dora@foco.test");
  const member = await s.account("eva@foco.test");
  const people: [string, "member"][] = [[member.id, "member"]];
  const one = await s.workspace("UNO", owner.id, people);
  const two = await s.workspace("DOS", owner.id, people);
  const remove = (workspaceId: string, key: string) =>
    deleteWorkspace(s.db, { actor: owner.actor, workspaceId, confirmKey: key });
  const channel = `user:${member.id}`;
  const client = await connect(s.url, member.cookies);
  await client.sub(channel);
  await remove(one, "UNO");
  await client.waitFor((m) => m.t === "event" && m.event.type === "workspace.deleted");
  const [last] = eventsOf(client);
  client.close();
  await client.closed;
  await remove(two, "DOS");
  await settle();

  const back = async (since: string) => {
    const again = await connect(s.url, member.cookies);
    again.send({ t: "sub", channel, since, sinceAt: last!.createdAt });
    await again.waitFor((m) => m.t === "event" && m.event["key"] === "DOS");
    await settle();
    again.close();
    expect(JSON.stringify(again.messages)).not.toContain("memberIds");
    expect(eventsOf(again).filter((event) => event["key"] === "DOS")).toHaveLength(1);
    return resyncs(again);
  };
  expect(await back(last!.id)).toBe(0);
  // Su último evento se fue con la cascada: los avisos, y después recargar.
  expect(await back(crypto.randomUUID())).toBe(1);
});
