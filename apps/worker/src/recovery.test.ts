// Avisos perdidos (TRD §7–§8): un worker sin conexión LISTEN no se entera de nada por NOTIFY, así
// que solo el barrido (cada 30 s, aquí llamado a mano como reloj simulado) entrega los eventos y
// cierra las sesiones revocadas o caducadas. events.missed-notify-recovered (parte del socket) y
// auth.session-revoked-closes-ws con el aviso perdido.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { removeMember, renameWorkspace } from "@foco/core";
import { addBoard, addProject } from "../../../packages/core/test/work";
import { connect, setUp } from "../test/support";

let s: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
  s = await setUp({ listen: false });
});
afterAll(async () => {
  await s.tearDown();
});

const settle = () => Bun.sleep(300);

test("events.missed-notify-recovered: lo confirmado sin aviso llega en la siguiente pasada", async () => {
  const owner = await s.account("sara@foco.test");
  const ws = await s.workspace("REC", owner.id, []);
  const client = await connect(s.url, owner.cookies);
  await client.sub(`ws:${ws}`);
  await renameWorkspace(s.db, { actor: owner.actor, workspaceId: ws, name: "Primero" });
  await renameWorkspace(s.db, { actor: owner.actor, workspaceId: ws, name: "Segundo" });
  await settle();
  expect(client.messages.filter((m) => m.t === "event")).toEqual([]);

  await s.worker.drain();
  await client.waitFor((m) => m.t === "event" && m.event["payload"] !== undefined);
  await settle();
  const names = client.messages.flatMap((m) =>
    m.t === "event" ? [(m.event["payload"] as { name: string }).name] : [],
  );
  expect(names).toEqual(["Primero", "Segundo"]);
  // Y cada uno queda encolado para `event.process` exactamente una vez, también tras otra pasada.
  await s.worker.drain();
  const ids = client.messages.flatMap((m) => (m.t === "event" ? [m.event.id] : []));
  expect(await Promise.all(ids.map((id) => s.enqueued(id)))).toEqual([1, 1]);
  client.close();
});

test("auth.session-revoked-closes-ws con el aviso perdido: el barrido cierra con 4001", async () => {
  const owner = await s.account("teo@foco.test");
  const ws = await s.workspace("SWP", owner.id, []);
  const client = await connect(s.url, owner.cookies);
  await client.sub(`ws:${ws}`);
  await s.db.execute(sql`DELETE FROM session WHERE user_id = ${owner.id}`);
  await settle();
  let closed = false;
  void client.closed.then(() => (closed = true));
  expect(closed).toBe(false);

  await s.worker.sweepCredentials();
  expect(await client.closed).toBe(4001);
  // Nada posterior le llega.
  await renameWorkspace(s.db, { actor: owner.actor, workspaceId: ws, name: "Tarde" });
  await s.worker.drain();
  expect(client.messages.filter((m) => m.t === "event")).toEqual([]);
});

test("una sesión que caduca cierra su socket a su hora; una alargada sigue abierta", async () => {
  const short = await s.account("ana@foco.test");
  const long = await s.account("bea@foco.test");
  const a = await connect(s.url, short.cookies);
  const b = await connect(s.url, long.cookies);
  await s.db.execute(
    sql`UPDATE session SET expires_at = now() + interval '1 second' WHERE user_id = ${short.id}`,
  );
  // El barrido toma la caducidad nueva de la base y reprograma el cierre.
  await s.worker.sweepCredentials();
  expect(await a.closed).toBe(4001);
  let closed = false;
  void b.closed.then(() => (closed = true));
  await settle();
  expect(closed).toBe(false);
  b.close();
});

test("un evento descartado por una caducidad ya renovada se repara con resync", async () => {
  const owner = await s.account("rita@foco.test");
  const ws = await s.workspace("RSY", owner.id, []);
  const client = await connect(s.url, owner.cookies);
  await client.sub(`ws:${ws}`);
  await s.db.execute(
    sql`UPDATE session SET expires_at = now() + interval '1 second' WHERE user_id = ${owner.id}`,
  );
  await s.worker.sweepCredentials();
  // La web la renueva, pero el worker no lo sabrá hasta leerla: el candado retiene esa lectura.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const isLocked = new Promise<void>((resolve) => (locked = resolve));
  const renewal = s.db.transaction(async (tx) => {
    await tx.execute(sql`LOCK TABLE session IN ACCESS EXCLUSIVE MODE`);
    await tx.execute(
      sql`UPDATE session SET expires_at = now() + interval '1 day' WHERE user_id = ${owner.id}`,
    );
    locked();
    await held;
  });
  await isLocked;
  await Bun.sleep(1_300);
  await renameWorkspace(s.db, { actor: owner.actor, workspaceId: ws, name: "Perdido" });
  await s.worker.drain();
  release();
  await renewal;
  expect(await client.waitFor((m) => m.t === "resync")).toEqual({
    t: "resync",
    channel: `ws:${ws}`,
  });
  expect(client.messages.filter((m) => m.t === "event")).toEqual([]);
  let closed = false;
  void client.closed.then(() => (closed = true));
  await settle();
  expect(closed).toBe(false);
  client.close();
});

test("la baja de un canal que no pudo salir por esa caducidad llega al renovarse", async () => {
  const owner = await s.account("pepa@foco.test");
  const member = await s.account("quique@foco.test");
  const ws = await s.workspace("LOS", owner.id, [[member.id, "member"]]);
  const client = await connect(s.url, member.cookies);
  await client.sub(`ws:${ws}`);
  await s.db.execute(
    sql`UPDATE session SET expires_at = now() + interval '1 second' WHERE user_id = ${member.id}`,
  );
  await s.worker.sweepCredentials();
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const isLocked = new Promise<void>((resolve) => (locked = resolve));
  const renewal = s.db.transaction(async (tx) => {
    await tx.execute(sql`LOCK TABLE session IN ACCESS EXCLUSIVE MODE`);
    await tx.execute(
      sql`UPDATE session SET expires_at = now() + interval '1 day' WHERE user_id = ${member.id}`,
    );
    locked();
    await held;
  });
  await isLocked;
  await Bun.sleep(1_300);
  await removeMember(s.db, { actor: owner.actor, workspaceId: ws, userId: member.id });
  await s.worker.drain();
  release();
  await renewal;
  expect(await client.waitFor((m) => m.t === "unsubscribed")).toEqual({
    t: "unsubscribed",
    channel: `ws:${ws}`,
    reason: "access_lost",
  });
  client.close();
});

test("la respuesta a un sub retenida por esa caducidad sale al renovarse", async () => {
  const owner = await s.account("olga@foco.test");
  const ws = await s.workspace("SUB", owner.id, []);
  const client = await connect(s.url, owner.cookies);
  await s.db.execute(
    sql`UPDATE session SET expires_at = now() + interval '1 second' WHERE user_id = ${owner.id}`,
  );
  await s.worker.sweepCredentials();
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const isLocked = new Promise<void>((resolve) => (locked = resolve));
  const renewal = s.db.transaction(async (tx) => {
    await tx.execute(sql`LOCK TABLE session IN ACCESS EXCLUSIVE MODE`);
    await tx.execute(
      sql`UPDATE session SET expires_at = now() + interval '1 day' WHERE user_id = ${owner.id}`,
    );
    locked();
    await held;
  });
  await isLocked;
  await Bun.sleep(1_300);
  client.send({ t: "sub", channel: `ws:${ws}` });
  await settle();
  expect(client.messages.some((m) => m.t === "subscribed")).toBe(false);
  release();
  await renewal;
  expect(await client.waitFor((m) => m.t === "subscribed")).toEqual({
    t: "subscribed",
    channel: `ws:${ws}`,
  });
  client.close();
});

test("una lista de presencia retenida por esa caducidad se rehace: quien perdió el acceso no la recibe", async () => {
  const owner = await s.account("dora@foco.test");
  const guest = await s.account("eva@foco.test");
  const ws = await s.workspace("PRE", owner.id, [[guest.id, "guest"]]);
  const projectId = await addProject(s.db, { workspaceId: ws });
  const { boardId } = await addBoard(s.db, { workspaceId: ws, projectId });
  await s.db.execute(sql`INSERT INTO grants (user_id, workspace_id, resource_type, resource_id,
                         level, granted_by)
                         VALUES (${guest.id}, ${ws}, 'project', ${projectId}, 'view', ${owner.id})`);
  const channel = `board:${boardId}`;
  const g = await connect(s.url, guest.cookies);
  const o = await connect(s.url, owner.cookies);
  await g.sub(channel);
  await o.sub(channel);
  await settle();
  g.messages.length = 0;
  await s.db.execute(
    sql`UPDATE session SET expires_at = now() + interval '1 second' WHERE user_id = ${guest.id}`,
  );
  await s.worker.sweepCredentials();
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const isLocked = new Promise<void>((resolve) => (locked = resolve));
  const renewal = s.db.transaction(async (tx) => {
    await tx.execute(sql`LOCK TABLE session IN ACCESS EXCLUSIVE MODE`);
    await tx.execute(
      sql`UPDATE session SET expires_at = now() + interval '1 day' WHERE user_id = ${guest.id}`,
    );
    locked();
    await held;
  });
  await isLocked;
  await Bun.sleep(1_300);
  o.send({ t: "presence", channel, state: "here" });
  await settle();
  // Retenida; mientras tanto pierde el acceso, y nadie se lo ha dicho aún al worker.
  await s.db.execute(sql`DELETE FROM grants WHERE user_id = ${guest.id}`);
  release();
  await renewal;
  await settle();
  g.send({ t: "ping" });
  await g.waitFor((m) => m.t === "pong");
  expect(g.messages.filter((m) => m.t === "presence")).toEqual([]);
  g.close();
  o.close();
});
