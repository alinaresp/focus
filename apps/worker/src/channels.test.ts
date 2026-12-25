// Canales de proyecto, tablero y tarea contra Postgres real (TRD §8): quién se suscribe, qué pasa al
// perder el acceso con el socket abierto, las transferencias y los límites por socket.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import {
  archiveProject,
  pauseFocus,
  removeMember,
  resumeFocus,
  startFocus,
  stopFocus,
  transferTask,
  unarchiveProject,
  updateTask,
} from "@foco/core";
import { MAX_CHANNELS, type ServerMessage } from "@foco/core/realtime-protocol";
import { emit } from "../../../packages/core/src/events/emit";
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

const eventsOf = (client: Client) => client.messages.flatMap((m) => (m.t === "event" ? [m] : []));
const isEvent = (type: string) => (m: ServerMessage) => m.t === "event" && m.event.type === type;
const lostChannels = (client: Client) =>
  client.messages.flatMap((m) =>
    m.t === "unsubscribed" && m.reason === "access_lost" ? [m.channel] : [],
  );

/** Un workspace con un proyecto compartido con un guest y otro que no, y una tarea en el primero. */
async function shared(key: string, people: [string, string]) {
  const owner = await s.account(`${people[0]}@foco.test`);
  const guest = await s.account(`${people[1]}@foco.test`);
  const ws = await s.workspace(key, owner.id, [[guest.id, "guest"]]);
  const [project, internal] = [
    await addProject(s.db, { workspaceId: ws }),
    await addProject(s.db, { workspaceId: ws }),
  ];
  const board = await addBoard(s.db, { workspaceId: ws, projectId: project });
  const other = await addBoard(s.db, { workspaceId: ws, projectId: internal });
  const task = await addTask(s.db, {
    workspaceId: ws,
    boardId: board.boardId,
    columnId: board.columns.not_started,
    title: "Compartida",
  });
  const grant = (type: "project" | "task", id: string) =>
    s.db.execute(sql`INSERT INTO grants (user_id, workspace_id, resource_type, resource_id, level,
                     granted_by) VALUES (${guest.id}, ${ws}, ${type}, ${id}, 'edit', ${owner.id})`);
  /** Quita el grant y emite su evento en la misma transacción, como hará compartir (F3-T01). */
  const revoke = (type: "project" | "task", id: string) =>
    s.db.transaction(async (tx) => {
      await tx.execute(sql`DELETE FROM grants WHERE user_id = ${guest.id} AND resource_id = ${id}`);
      await emit(tx, {
        type: "grant.revoked",
        workspaceId: ws,
        actor: { userId: owner.id, client: "web" },
        payload: { userId: guest.id, resourceType: type, resourceId: id },
      });
    });
  const rename = (title: string) =>
    updateTask(s.db, { actor: owner.actor, taskId: task.id, changes: { title } });
  const channels = [`project:${project}`, `board:${board.boardId}`, `task:${task.id}`];
  return {
    owner,
    guest,
    ws,
    project,
    internal,
    board,
    other,
    task,
    grant,
    revoke,
    rename,
    channels,
  };
}

const subscribe = async (client: Client, channels: string[]) => {
  for (const channel of channels) {
    expect(await client.sub(channel)).toEqual({ t: "subscribed", channel });
  }
};

describe("suscripción", () => {
  test("ws.sub-unauthorized-channel-not-found: sin grant, not_found y ningún evento", async () => {
    const w = await shared("SUA", ["ana", "bea"]);
    await w.grant("task", w.task.id);
    const stranger = await s.account("carla@foco.test");
    const g = await connect(s.url, w.guest.cookies);
    const x = await connect(s.url, stranger.cookies);
    const o = await connect(s.url, w.owner.cookies);
    const [project, board, task] = w.channels as [string, string, string];
    for (const channel of [project, board, `board:${w.other.boardId}`, `ws:${w.ws}`]) {
      expect(await g.sub(channel)).toEqual({ t: "error", code: "not_found", channel });
    }
    for (const channel of w.channels) {
      expect(await x.sub(channel)).toEqual({ t: "error", code: "not_found", channel });
    }
    await subscribe(g, [task]);
    await subscribe(o, [board]);
    await w.rename("Otra");
    await o.waitFor(isEvent("task.updated"));
    await g.waitFor(isEvent("task.updated"));
    // Con grant de tarea, el evento va sin su proyecto ni su tablero.
    expect(JSON.stringify(g.messages.filter((m) => m.t === "event"))).not.toContain(w.project);
    expect(eventsOf(x)).toEqual([]);
    for (const client of [g, x, o]) client.close();
  });
});

describe("realtime.revoke-closes-subscriptions", () => {
  test("escalation.revoked-grant-mid-session: unsubscribed y ningún evento más", async () => {
    const w = await shared("RGR", ["dora", "eva"]);
    await w.grant("project", w.project);
    const g = await connect(s.url, w.guest.cookies);
    const o = await connect(s.url, w.owner.cookies);
    await subscribe(g, w.channels);
    await subscribe(o, w.channels);
    await w.rename("Antes");
    await g.waitFor(isEvent("task.updated"));

    await w.revoke("project", w.project);
    await w.rename("Después");
    await o.waitFor(
      (m) => m.t === "event" && JSON.stringify(m.event["payload"]).includes("Después"),
    );
    expect(lostChannels(g).toSorted()).toEqual(w.channels.toSorted());
    expect(JSON.stringify(g.messages)).not.toContain("Después");
    // Ni la revocación misma, que es de quien gestiona personas.
    expect(eventsOf(g).every((m) => m.event.type === "task.updated")).toBe(true);
    // Y no puede volver a entrar.
    g.messages.length = 0;
    expect((await g.sub(w.channels[0]!)).t).toBe("error");
    g.close();
    o.close();
  });

  test("quitar la membresía, y un cambio de seq menor confirmado después", async () => {
    const w = await shared("RMB", ["fina", "gala"]);
    await w.grant("project", w.project);
    const g = await connect(s.url, w.guest.cookies);
    const o = await connect(s.url, w.owner.cookies);
    await subscribe(g, w.channels);
    await subscribe(o, w.channels);
    // Un cambio de la tarea toma su `seq` y sigue abierto mientras se quita al guest.
    let commit!: () => void;
    const held = new Promise<void>((resolve) => (commit = resolve));
    let taken!: () => void;
    const isTaken = new Promise<void>((resolve) => (taken = resolve));
    const late = s.db.transaction(async (tx) => {
      await emit(tx, {
        type: "task.updated",
        workspaceId: w.ws,
        projectId: w.project,
        boardId: w.board.boardId,
        taskId: w.task.id,
        actor: { userId: w.owner.id, client: "web" },
        payload: { title: "Tarde", changes: { title: "Tarde" } },
      });
      taken();
      await held;
    });
    await isTaken;
    await removeMember(s.db, { actor: w.owner.actor, workspaceId: w.ws, userId: w.guest.id });
    await g.waitFor((m) => m.t === "unsubscribed" && m.channel === w.channels[2]);
    commit();
    await late;
    await o.waitFor(isEvent("task.updated"));
    expect(lostChannels(g).toSorted()).toEqual(w.channels.toSorted());
    expect(eventsOf(g)).toEqual([]);
    g.close();
    o.close();
  });

  test("con LISTEN caída: se recomprueba antes de entregar nada", async () => {
    const w = await shared("RLI", ["hugo", "ivan"]);
    await w.grant("project", w.project);
    const g = await connect(s.url, w.guest.cookies);
    const o = await connect(s.url, w.owner.cookies);
    await subscribe(g, w.channels);
    await subscribe(o, w.channels);
    await s.db.execute(sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
                           WHERE datname = current_database() AND application_name = 'foco-listen'`);
    // El cambio, con `seq` menor que la revocación; ninguno de los dos avisos llega.
    await w.rename("Sin aviso");
    await w.revoke("project", w.project);
    await o.waitFor(isEvent("task.updated"));
    expect(lostChannels(g).toSorted()).toEqual(w.channels.toSorted());
    expect(eventsOf(g)).toEqual([]);
    await s.listening();
    g.close();
    o.close();
  });
});

describe("realtime.transfer-reaches-both-boards", () => {
  test("el origen la quita, el destino la añade y el guest solo sabe que salió", async () => {
    const w = await shared("TRF", ["juan", "kike"]);
    await w.grant("project", w.project);
    const child = await addTask(s.db, {
      workspaceId: w.ws,
      boardId: w.board.boardId,
      columnId: w.board.columns.not_started,
      parentId: w.task.id,
      title: "Hija",
    });
    const from = await connect(s.url, w.owner.cookies);
    const to = await connect(s.url, w.owner.cookies);
    const g = await connect(s.url, w.guest.cookies);
    const [, board, task] = w.channels as [string, string, string];
    await subscribe(from, [board]);
    await subscribe(to, [`board:${w.other.boardId}`]);
    await subscribe(g, [board, task, `task:${child.id}`]);

    await transferTask(s.db, {
      actor: w.owner.actor,
      taskId: w.task.id,
      boardId: w.other.boardId,
    });
    for (const client of [from, to]) {
      const message = await client.waitFor(isEvent("task.transferred"));
      expect(message).toMatchObject({
        event: { boardId: w.other.boardId, payload: { fromBoardId: w.board.boardId } },
      });
    }
    const left = await g.waitFor((m) => m.t === "event");
    const [sent] = eventsOf(from);
    expect(left).toEqual({
      t: "event",
      channel: board,
      event: {
        id: sent!.event.id,
        seq: sent!.event.seq,
        createdAt: sent!.event.createdAt,
        type: "task.left",
        taskId: w.task.id,
        boardId: w.board.boardId,
      },
    });
    // La tarea y su subtarea dejan de ser suyas; el tablero, no.
    expect(lostChannels(g).toSorted()).toEqual([task, `task:${child.id}`].toSorted());
    await w.rename("En Interno");
    await to.waitFor(isEvent("task.updated"));
    expect(eventsOf(g)).toHaveLength(1);
    expect(JSON.stringify(g.messages)).not.toContain(w.other.boardId);
    for (const client of [from, to, g]) client.close();
  });
});

test("quien solo sigue una subtarea se entera de lo que cambia con su padre", async () => {
  const w = await shared("SUB", ["quique", "rita"]);
  const child = await addTask(s.db, {
    workspaceId: w.ws,
    boardId: w.board.boardId,
    columnId: w.board.columns.not_started,
    parentId: w.task.id,
    title: "Hija",
  });
  await w.grant("task", child.id);
  const g = await connect(s.url, w.guest.cookies);
  const channel = `task:${child.id}`;
  await subscribe(g, [channel]);

  // Y al revés: el padre, de lo que cambia en ella.
  const up = await connect(s.url, w.owner.cookies);
  await subscribe(up, [`task:${w.task.id}`]);
  await updateTask(s.db, { actor: w.owner.actor, taskId: child.id, changes: { title: "Otra" } });
  const changed = await up.waitFor((m) => m.t === "event");
  expect(changed).toMatchObject({ event: { type: "task.subtask_changed", taskId: w.task.id } });
  expect(JSON.stringify(changed)).not.toContain(child.id);
  up.close();
  await g.waitFor((m) => m.t === "event" && m.event.type === "task.updated");

  await transferTask(s.db, { actor: w.owner.actor, taskId: w.task.id, boardId: w.other.boardId });
  const notice = await g.waitFor((m) => m.t === "event" && m.event.type === "task.parent_changed");
  expect(notice).toMatchObject({
    channel,
    event: { type: "task.parent_changed", taskId: child.id },
  });
  expect(JSON.stringify(notice)).not.toContain(w.task.id);
  // Su grant es de la subtarea: la conserva.
  expect(lostChannels(g)).toEqual([]);
  g.close();
});

test("ws.focus-private-to-owner: nadie más ve quién está en foco; los suyos, en todos sus equipos", async () => {
  const w = await shared("PRV", ["sara", "teo"]);
  await w.grant("task", w.task.id);
  const channels = [
    `ws:${w.ws}`,
    `project:${w.project}`,
    `board:${w.board.boardId}`,
    `task:${w.task.id}`,
  ];
  const watcher = await connect(s.url, w.owner.cookies);
  await subscribe(watcher, channels);
  const mine = await connect(s.url, w.guest.cookies);
  await subscribe(mine, [`user:${w.guest.id}`]);

  const { actor } = w.guest;
  await startFocus(s.db, { actor, kind: "focus", taskId: w.task.id });
  await pauseFocus(s.db, { actor });
  await resumeFocus(s.db, { actor });
  await stopFocus(s.db, { actor });
  await mine.waitFor((m) => m.t === "event" && m.event.type === "pomodoro.completed");
  expect(eventsOf(mine).map((m) => m.event.type)).toEqual([
    "pomodoro.started",
    "pomodoro.paused",
    "pomodoro.resumed",
    "pomodoro.completed",
  ]);
  const notice = await watcher.waitFor((m) => m.t === "event");
  expect(notice).toMatchObject({
    channel: `task:${w.task.id}`,
    event: { type: "task.time_changed", taskId: w.task.id },
  });
  // Uno posterior: ya salió todo lo anterior.
  await w.rename("Después");
  await watcher.waitFor(isEvent("task.updated"));
  expect(eventsOf(watcher).filter((m) => m.event.type.startsWith("pomodoro."))).toEqual([]);
  expect(eventsOf(watcher).filter((m) => m.event.type === "task.time_changed")).toHaveLength(1);
  expect(JSON.stringify(watcher.messages)).not.toContain(w.guest.id);
  for (const client of [watcher, mine]) client.close();
});

test("ws.archived-reaches-task: quien solo tiene la tarea sabe que se archivó, sin saber qué proyecto", async () => {
  const w = await shared("ARC", ["vera", "ciro"]);
  await w.grant("task", w.task.id);
  const elsewhere = await addTask(s.db, {
    workspaceId: w.ws,
    boardId: w.other.boardId,
    columnId: w.other.columns.not_started,
  });
  const g = await connect(s.url, w.guest.cookies);
  await subscribe(g, [`task:${w.task.id}`]);
  const o = await connect(s.url, w.owner.cookies);
  await subscribe(o, [`task:${elsewhere.id}`, `project:${w.project}`]);
  await archiveProject(s.db, { actor: w.owner.actor, projectId: w.project });
  await o.waitFor(isEvent("project.archived"));
  await unarchiveProject(s.db, { actor: w.owner.actor, projectId: w.project });
  await o.waitFor(isEvent("project.unarchived"));
  await w.rename("Después");
  await g.waitFor(isEvent("task.updated"));
  expect(eventsOf(g).map((m) => [m.channel, m.event.type])).toEqual([
    [`task:${w.task.id}`, "task.project_changed"],
    [`task:${w.task.id}`, "task.project_changed"],
    [`task:${w.task.id}`, "task.updated"],
  ]);
  expect(JSON.stringify(g.messages)).not.toContain(w.project);
  // La tarea de otro proyecto no se entera.
  expect(eventsOf(o).filter((m) => m.channel === `task:${elsewhere.id}`)).toEqual([]);
  for (const client of [g, o]) client.close();
});

describe("límites", () => {
  test("ws.sub-flood-limited-to-50: ni de golpe ni con calma pasa de 50", async () => {
    const owner = await s.account("lola@foco.test");
    const ws = await s.workspace("FLD", owner.id, []);
    const channels: string[] = [];
    for (let i = 0; i < MAX_CHANNELS + 5; i++) {
      channels.push(`project:${await addProject(s.db, { workspaceId: ws })}`);
    }
    const flood = await connect(s.url, owner.cookies);
    for (let i = 0; i < 1_000; i++)
      flood.send({ t: "sub", channel: channels[i % channels.length] });
    expect(await flood.closed).toBe(1008);
    const answered = flood.messages.filter((m) => m.t === "subscribed").length;
    expect(answered).toBeLessThanOrEqual(MAX_CHANNELS);

    const calm = await connect(s.url, owner.cookies);
    for (const [index, channel] of channels.entries()) {
      if (index > 0 && index % 15 === 0) await Bun.sleep(800);
      calm.send({ t: "sub", channel });
    }
    const last = channels.at(-1)!;
    expect(
      await calm.waitFor((m) => (m.t === "error" || m.t === "subscribed") && m.channel === last),
    ).toEqual({ t: "error", code: "rate_limited", channel: last });
    const accepted = calm.messages.flatMap((m) => (m.t === "subscribed" ? [m.channel] : []));
    expect(accepted).toEqual(channels.slice(0, MAX_CHANNELS));
    // Repetir uno abierto no cuenta; soltar uno deja sitio.
    await Bun.sleep(800);
    calm.messages.length = 0;
    await subscribe(calm, [channels[0]!]);
    calm.send({ t: "unsub", channel: channels[1] });
    await subscribe(calm, [last]);
    calm.close();
  }, 15_000);

  test("ws.message-over-64kb-closed: 1 MB cierra; 64 KB justos se leen", async () => {
    const { cookies } = await s.account("mia@foco.test");
    const big = await connect(s.url, cookies);
    big.send(JSON.stringify({ t: "ping", x: "x".repeat(1024 * 1024) }));
    expect([1006, 1009]).toContain(await big.closed);
    const exact = await connect(s.url, cookies);
    // Un `ping` con espacios hasta el tamaño máximo: sigue siendo del protocolo.
    exact.send('{"t":"ping"}'.padEnd(64 * 1024));
    await exact.waitFor((m) => m.t === "pong");
    exact.close();
  });

  test("ws.binary-frame-closed, también con un mensaje válido dentro", async () => {
    const { cookies } = await s.account("nora@foco.test");
    for (const bytes of [
      new Uint8Array([1, 2, 3]),
      new TextEncoder().encode(JSON.stringify({ t: "ping" })),
    ]) {
      const client = await connect(s.url, cookies);
      client.send(bytes);
      expect(await client.closed).toBe(1003);
      expect(client.messages.some((m) => m.t === "pong")).toBe(false);
    }
  });

  test("ws.unknown-message-type-closed: tipo inventado, campos de más o JSON roto", async () => {
    const { id, cookies } = await s.account("olga@foco.test");
    for (const bad of [
      { t: "admin" },
      { t: "ping", extra: true },
      { t: "sub", channel: "todo" },
      { t: "sub", channel: `user:${id}`, userId: id },
      [],
      "no es json",
    ]) {
      const client = await connect(s.url, cookies);
      client.send(bad);
      expect(await client.closed).toBe(1008);
    }
  });

  test("ws.idle-socket-closed-at-60s: sin ping se cierra; con ping, no", async () => {
    const { id, cookies } = await s.account("pepa@foco.test");
    const quiet = await connect(s.url, cookies);
    const alive = await connect(s.url, cookies);
    s.worker.closeIdle(Date.now() + 55_000);
    await Bun.sleep(1_200);
    // Cualquier otro mensaje no cuenta como ping.
    await quiet.sub(`user:${id}`);
    alive.send({ t: "ping" });
    await alive.waitFor((m) => m.t === "pong");
    // 60 s después de abrirse, y algo menos desde el ping del otro.
    s.worker.closeIdle(Date.now() + 59_000);
    expect(await quiet.closed).toBe(4002);
    alive.messages.length = 0;
    alive.send({ t: "ping" });
    await alive.waitFor((m) => m.t === "pong");
    alive.close();
  });
});
