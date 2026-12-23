// Presencia contra Postgres real (TRD §8): quién ve un tablero o una tarea, con la identidad del
// socket y solo entre quienes pueden leerlo.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { removeMember } from "@foco/core";
import { addBoard, addProject, addTask } from "../../../packages/core/test/work";
import { type Client, connect, setUp } from "../test/support";

let s: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
  s = await setUp({ listen: true });
  await s.listening();
});
afterAll(async () => {
  await s.tearDown();
});

const lists = (client: Client, channel: string) =>
  client.messages.flatMap((m) =>
    m.t === "presence" && m.channel === channel ? [m.users.map((user) => user.userId)] : [],
  );
/** Espera a que la última lista recibida sea exactamente esa. */
const sees = (client: Client, channel: string, userIds: string[]) =>
  client.waitFor(
    () =>
      JSON.stringify(lists(client, channel).at(-1)?.toSorted()) ===
      JSON.stringify(userIds.toSorted()),
  );

async function room(key: string, names: [string, string, string]) {
  const [owner, member, guest] = await Promise.all(
    names.map((name) => s.account(`${name}@foco.test`)),
  );
  const ws = await s.workspace(key, owner!.id, [
    [member!.id, "member"],
    [guest!.id, "guest"],
  ]);
  const project = await addProject(s.db, { workspaceId: ws });
  const { boardId, columns } = await addBoard(s.db, { workspaceId: ws, projectId: project });
  const task = await addTask(s.db, { workspaceId: ws, boardId, columnId: columns.not_started });
  await s.db.execute(sql`INSERT INTO grants (user_id, workspace_id, resource_type, resource_id,
                         level, granted_by)
                         VALUES (${guest!.id}, ${ws}, 'task', ${task.id}, 'view', ${owner!.id})`);
  return {
    owner: owner!,
    member: member!,
    guest: guest!,
    ws,
    board: `board:${boardId}`,
    task: `task:${task.id}`,
  };
}

const watch = async (client: Client, channel: string) => {
  expect((await client.sub(channel)).t).toBe("subscribed");
  client.send({ t: "presence", channel, state: "here" });
};

test("ws.presence-spoof-user-id-ignored: la identidad es la del socket", async () => {
  const r = await room("PSP", ["ana", "bea", "carla"]);
  const o = await connect(s.url, r.owner.cookies);
  const m = await connect(s.url, r.member.cookies);
  await watch(o, r.board);
  await m.sub(r.board);
  // Dice ser el guest, y además manda una lista de su cosecha.
  m.send({
    t: "presence",
    channel: r.board,
    state: "here",
    userId: r.guest.id,
    users: [{ userId: r.guest.id }],
  });
  await sees(o, r.board, [r.member.id]);
  expect(JSON.stringify(o.messages)).not.toContain(r.guest.id);
  // Cada cual recibe a los demás, nunca a sí mismo.
  await sees(m, r.board, [r.owner.id]);
  const last = o.messages.findLast((x) => x.t === "presence");
  // Solo lo público de cada persona: ni email ni rol.
  expect(last?.t === "presence" ? Object.keys(last.users[0]!).toSorted() : []).toEqual([
    "handle",
    "image",
    "name",
    "userId",
  ]);
  o.close();
  m.close();
});

test("entra, se oculta, vuelve y se va; con dos pestañas sigue hasta la última", async () => {
  const r = await room("PIN", ["dora", "eva", "fina"]);
  const o = await connect(s.url, r.owner.cookies);
  await watch(o, r.task);
  const first = await connect(s.url, r.member.cookies);
  const second = await connect(s.url, r.member.cookies);
  // Que salga antes la lista de quien ya estaba.
  await Bun.sleep(300);
  // Abierta en segundo plano: aún no la ve, pero ya sabe quién está.
  await first.sub(r.task);
  first.send({ t: "presence", channel: r.task, state: "away" });
  await sees(first, r.task, [r.owner.id]);
  await watch(first, r.task);
  await watch(second, r.task);
  await sees(o, r.task, [r.member.id]);
  first.send({ t: "presence", channel: r.task, state: "away" });
  await Bun.sleep(300);
  expect(lists(o, r.task).at(-1)).toEqual([r.member.id]);
  second.send({ t: "presence", channel: r.task, state: "away" });
  await sees(o, r.task, []);
  // Quien la tiene oculta sigue suscrito y se entera de los demás.
  await sees(first, r.task, [r.owner.id]);
  second.send({ t: "presence", channel: r.task, state: "here" });
  await sees(o, r.task, [r.member.id]);
  second.send({ t: "unsub", channel: r.task });
  await sees(o, r.task, []);
  first.send({ t: "presence", channel: r.task, state: "here" });
  await sees(o, r.task, [r.member.id]);
  first.close();
  await sees(o, r.task, []);
  o.close();
  second.close();
});

test("solo en tableros y tareas a los que se está suscrito", async () => {
  const r = await room("PNO", ["gala", "hugo", "ivan"]);
  const o = await connect(s.url, r.owner.cookies);
  const g = await connect(s.url, r.guest.cookies);
  await watch(o, r.board);
  // El guest de tarea no puede estar en el tablero, ni enterarse de quién está.
  g.send({ t: "presence", channel: r.board, state: "here" });
  expect(await g.waitFor((x) => x.t === "error")).toEqual({
    t: "error",
    code: "not_found",
    channel: r.board,
  });
  const channel = `ws:${r.ws}`;
  await o.sub(channel);
  o.send({ t: "presence", channel, state: "here" });
  expect(await o.waitFor((x) => x.t === "error")).toEqual({ t: "error", code: "invalid", channel });
  await Bun.sleep(300);
  expect(lists(o, r.board).every((users) => users.length === 0)).toBe(true);
  expect(g.messages.some((x) => x.t === "presence")).toBe(false);
  // En su tarea sí: ve y le ven.
  await watch(o, r.task);
  await watch(g, r.task);
  await sees(g, r.task, [r.owner.id]);
  await sees(o, r.task, [r.guest.id]);
  o.close();
  g.close();
});

test("quien pierde el acceso deja de aparecer y de recibir la lista", async () => {
  const r = await room("PLO", ["juan", "kike", "lola"]);
  const o = await connect(s.url, r.owner.cookies);
  const m = await connect(s.url, r.member.cookies);
  const g = await connect(s.url, r.guest.cookies);
  for (const client of [o, m, g]) await watch(client, r.task);
  await sees(o, r.task, [r.member.id, r.guest.id]);
  // Sin evento ni aviso (LISTEN no se entera): aun así, la lista siguiente ya no cuenta con él.
  await s.db.execute(sql`DELETE FROM grants WHERE user_id = ${r.guest.id}`);
  g.messages.length = 0;
  m.send({ t: "presence", channel: r.task, state: "away" });
  await sees(o, r.task, []);
  expect(g.messages.some((x) => x.t === "presence")).toBe(false);
  m.send({ t: "presence", channel: r.task, state: "here" });
  await sees(o, r.task, [r.member.id]);
  await removeMember(s.db, { actor: r.owner.actor, workspaceId: r.ws, userId: r.member.id });
  await sees(o, r.task, []);
  for (const client of [o, m, g]) client.close();
});
