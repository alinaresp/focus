// Worker de tiempo real con su conexión LISTEN (TRD §7–§8), contra Postgres real y Better Auth real:
// handshake, canales `ws:` y `user:` (los demás, en channels.test.ts), reparto filtrado por `core` y cierre 4001 al revocar.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import {
  changeMemberRole,
  createInvitation,
  deleteWorkspace,
  removeMember,
  renameWorkspace,
} from "@foco/core";
import type { ServerMessage } from "@foco/core/realtime-protocol";
import { emit } from "../../../packages/core/src/events/emit";
import { APP_URL, connect, handshake, setUp } from "../test/support";

let s: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
  s = await setUp({ listen: true });
  await s.listening();
});
afterAll(async () => {
  await s.tearDown();
});

const eventsOf = (messages: ServerMessage[], type?: string) =>
  messages.flatMap((m) =>
    m.t === "event" && (type === undefined || m.event.type === type) ? [m] : [],
  );

describe("handshake", () => {
  test("ws.upgrade-on-wrong-path-rejected: fuera de WS_PATH no hay socket", async () => {
    const { cookies } = await s.account("ana@foco.test");
    const headers = { origin: APP_URL, cookie: cookies.join("; ") };
    for (const path of ["/otra", "/ws/x", "/ws/", "/WS", "/x/ws", "/health"]) {
      expect(await handshake(s.worker.port, path, headers)).toBe(404);
    }
  });

  // Coolify recorta por defecto el prefijo del dominio: `https://foco/ws` llega como `/`.
  test("infra.ws-prefix-stripped: sin el prefijo entra igual, con las mismas comprobaciones", async () => {
    const { cookies } = await s.account("fina@foco.test");
    const cookie = cookies.join("; ");
    for (const path of ["/", "/ws"]) {
      expect(await handshake(s.worker.port, path, { origin: APP_URL, cookie })).toBe(101);
      expect(await handshake(s.worker.port, path, { origin: "http://otro.test", cookie })).toBe(
        403,
      );
      expect(await handshake(s.worker.port, path, { origin: APP_URL })).toBe(401);
      // Sin pedir un socket no hay nada que ver.
      expect((await fetch(`http://127.0.0.1:${s.worker.port}${path}`)).status).toBe(426);
    }
    const client = await connect(s.url.replace(/ws$/, ""), cookies);
    client.close();
  });

  test("ws.cross-origin-upgrade-rejected: Origin ajeno o ausente", async () => {
    const { cookies } = await s.account("bea@foco.test");
    const cookie = cookies.join("; ");
    for (const origin of [
      "http://otro.test",
      "http://foco.test:8080",
      "https://foco.test",
      "null",
    ]) {
      expect(await handshake(s.worker.port, "/ws", { origin, cookie })).toBe(403);
    }
    expect(await handshake(s.worker.port, "/ws", { cookie })).toBe(403);
    await expect(connect(s.url, cookies, "http://otro.test")).rejects.toThrow("cerrado");
  });

  test("sin cookie, o con una que no es de ninguna sesión, no hay socket", async () => {
    expect(await handshake(s.worker.port, "/ws", { origin: APP_URL })).toBe(401);
    const cookie = "better-auth.session_token=inventada.firma";
    expect(await handshake(s.worker.port, "/ws", { origin: APP_URL, cookie })).toBe(401);
  });

  test("ws.cookie-stolen-but-session-revoked: la caché de la cookie no basta", async () => {
    const { id, cookies } = await s.account("carla@foco.test");
    // La cookie cacheada de Better Auth sigue vigente (60 s); la sesión ya no existe en la base.
    expect(cookies.some((cookie) => cookie.includes("session_data"))).toBe(true);
    await s.db.execute(sql`DELETE FROM session WHERE user_id = ${id}`);
    const status = await handshake(s.worker.port, "/ws", {
      origin: APP_URL,
      cookie: cookies.join("; "),
    });
    expect(status).toBe(401);
  });
});

describe("canales", () => {
  test("ws.user-channel-not-spoofable: el canal de otra cuenta no existe", async () => {
    const dora = await s.account("dora@foco.test");
    const eva = await s.account("eva@foco.test");
    const client = await connect(s.url, dora.cookies);
    expect(await client.sub(`user:${eva.id}`)).toEqual({
      t: "error",
      code: "not_found",
      channel: `user:${eva.id}`,
    });
    expect(await client.sub(`user:${dora.id}`)).toEqual({
      t: "subscribed",
      channel: `user:${dora.id}`,
    });
    client.close();
  });
});

describe("reparto", () => {
  test("cada evento llega solo a quien puede verlo (guest, member, admin y fila 43)", async () => {
    const owner = await s.account("gala@foco.test");
    const admin = await s.account("hugo@foco.test");
    const member = await s.account("ivan@foco.test");
    const guest = await s.account("juan@foco.test");
    const ws = await s.workspace("REP", owner.id, [
      [admin.id, "admin"],
      [member.id, "member"],
      [guest.id, "guest"],
    ]);
    await s.grantView(ws, guest.id, owner.id);
    const channel = `ws:${ws}`;
    const [o, a, m, g] = await Promise.all(
      [owner, admin, member, guest].map((p) => connect(s.url, p.cookies)),
    );
    for (const client of [o!, a!, m!]) expect((await client.sub(channel)).t).toBe("subscribed");
    // ws.guest-cannot-sub-workspace-channel: not_found, aunque tenga grant en ese workspace.
    expect(await g!.sub(channel)).toEqual({ t: "error", code: "not_found", channel });

    // Fila 43: invitaciones y cambios de rol solo para quien gestiona personas.
    await createInvitation(s.db, {
      actor: owner.actor,
      workspaceId: ws,
      email: "nadie@foco.test",
      role: "member",
    });
    // El admin la recibe mientras lo es; después se le degrada.
    await a!.waitFor((x) => x.t === "event" && x.event.type === "invitation.created");
    await changeMemberRole(s.db, {
      actor: owner.actor,
      workspaceId: ws,
      userId: admin.id,
      role: "member",
    });
    await renameWorkspace(s.db, { actor: owner.actor, workspaceId: ws, name: "Reparto" });

    for (const client of [o!, a!, m!]) {
      await client.waitFor((x) => x.t === "event" && x.event.type === "workspace.renamed");
    }
    expect(eventsOf(o!.messages).map((x) => x.event.type)).toEqual([
      "invitation.created",
      "member.role_changed",
      "workspace.renamed",
    ]);
    // El admin dejó de serlo con el cambio de rol: desde ahí ya no ve lo de personas, solo que el
    // suyo cambió.
    expect(eventsOf(a!.messages).map((x) => x.event.type)).toEqual([
      "invitation.created",
      "member.own_role_changed",
      "workspace.renamed",
    ]);
    const own = eventsOf(a!.messages, "member.own_role_changed")[0]!;
    expect(Object.keys(own.event).toSorted()).toEqual(["createdAt", "id", "seq", "type"]);
    expect(eventsOf(m!.messages).map((x) => x.event.type)).toEqual(["workspace.renamed"]);
    expect(eventsOf(g!.messages)).toEqual([]);
    const renamed = eventsOf(m!.messages, "workspace.renamed")[0]!;
    expect(renamed).toMatchObject({
      channel,
      event: { workspaceId: ws, payload: { name: "Reparto" } },
    });
    for (const client of [o!, a!, m!, g!]) client.close();
  });

  test("perder la membresía da de baja el canal antes de cualquier evento posterior", async () => {
    const owner = await s.account("kike@foco.test");
    const member = await s.account("lola@foco.test");
    const ws = await s.workspace("BAJ", owner.id, [[member.id, "member"]]);
    const channel = `ws:${ws}`;
    const o = await connect(s.url, owner.cookies);
    const m = await connect(s.url, member.cookies);
    await o.sub(channel);
    await m.sub(channel);

    await removeMember(s.db, { actor: owner.actor, workspaceId: ws, userId: member.id });
    await renameWorkspace(s.db, { actor: owner.actor, workspaceId: ws, name: "Sin Lola" });
    await o.waitFor((x) => x.t === "event" && x.event.type === "workspace.renamed");
    expect(await m.waitFor((x) => x.t === "unsubscribed")).toEqual({
      t: "unsubscribed",
      channel,
      reason: "access_lost",
    });
    // Ni el propio member.removed ni nada posterior le llega.
    expect(eventsOf(m.messages)).toEqual([]);
    o.close();
    m.close();
  });

  test("events.workspace-deleted-survives-cascade: baja del canal y aviso por user: sin miembros", async () => {
    const owner = await s.account("mia@foco.test");
    const onWs = await s.account("nora@foco.test");
    const onUser = await s.account("olga@foco.test");
    const ws = await s.workspace("DEL", owner.id, [
      [onWs.id, "member"],
      [onUser.id, "member"],
    ]);
    const a = await connect(s.url, onWs.cookies);
    const b = await connect(s.url, onUser.cookies);
    await a.sub(`ws:${ws}`);
    await a.sub(`user:${onWs.id}`);
    await b.sub(`user:${onUser.id}`);

    await deleteWorkspace(s.db, { actor: owner.actor, workspaceId: ws, confirmKey: "DEL" });

    expect(await a.waitFor((x) => x.t === "unsubscribed")).toEqual({
      t: "unsubscribed",
      channel: `ws:${ws}`,
      reason: "access_lost",
    });
    for (const [client, person] of [
      [a, onWs],
      [b, onUser],
    ] as const) {
      const notice = await client.waitFor((x) => x.t === "event");
      expect(notice).toMatchObject({
        channel: `user:${person.id}`,
        event: { type: "workspace.deleted", workspaceId: ws, key: "DEL" },
      });
      // Sin la lista de miembros: ni el campo ni los ids de los demás.
      const raw = JSON.stringify(notice);
      expect(raw).not.toContain("memberIds");
      expect(raw).not.toContain(owner.id);
    }
    // Sus eventos se fueron con la cascada; solo queda el aviso, sin workspace.
    const left = await s.db.execute(sql`SELECT type FROM events WHERE workspace_id = ${ws}`);
    expect((left as unknown as { rows: unknown[] }).rows).toEqual([]);
    a.close();
    b.close();
  });

  test("realtime.oversized-event-delivered: un evento de 64.000 bytes llega completo", async () => {
    const owner = await s.account("pepa@foco.test");
    const ws = await s.workspace("BIG", owner.id, []);
    const client = await connect(s.url, owner.cookies);
    await client.sub(`ws:${ws}`);
    const name = "n".repeat(64_000);
    await s.db.transaction((tx) =>
      emit(tx, {
        type: "workspace.renamed",
        workspaceId: ws,
        actor: { userId: owner.id, client: "web" },
        payload: { name },
      }),
    );
    const message = await client.waitFor((x) => x.t === "event");
    expect(message.t === "event" && (message.event["payload"] as { name: string }).name).toBe(name);
    client.close();
  });
});

describe("auth.session-revoked-closes-ws", () => {
  test("revocar la sesión cierra su socket con 4001 por el aviso, sin esperar al barrido", async () => {
    const owner = await s.account("quique@foco.test");
    const ws = await s.workspace("REV", owner.id, []);
    const client = await connect(s.url, owner.cookies);
    await client.sub(`ws:${ws}`);
    // Cerrar sesión desde la web: Better Auth borra la fila y el trigger avisa al worker.
    const out = await s.t.call("/sign-out", { method: "POST", cookies: owner.cookies });
    expect(out.status).toBe(200);
    expect(await client.closed).toBe(4001);
    await renameWorkspace(s.db, { actor: owner.actor, workspaceId: ws, name: "Tras cerrar" });
    await s.worker.drain();
    expect(eventsOf(client.messages)).toEqual([]);
  });

  test("al recuperar LISTEN se recomprueba todo: un aviso perdido no deja el socket abierto", async () => {
    const owner = await s.account("rita@foco.test");
    const client = await connect(s.url, owner.cookies);
    // Se corta la conexión LISTEN y, mientras reconecta, se revoca la sesión: el aviso se pierde.
    await s.db.execute(sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
                           WHERE datname = current_database() AND application_name = 'foco-listen'`);
    await s.db.execute(sql`DELETE FROM session WHERE user_id = ${owner.id}`);
    expect(await client.closed).toBe(4001);
    await s.listening();
  });

  test("tras reconectar LISTEN, ninguna entrega sale antes de revalidar las credenciales", async () => {
    const owner = await s.account("sara@foco.test");
    const ws = await s.workspace("GAT", owner.id, []);
    const client = await connect(s.url, owner.cookies);
    await client.sub(`ws:${ws}`);
    // Se corta LISTEN; un barrido reabre la compuerta durante la caída y, después, sin nadie
    // escuchando, se revoca la sesión: el aviso se pierde.
    await s.db.execute(sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
                           WHERE datname = current_database() AND application_name = 'foco-listen'`);
    // El worker nota la caída enseguida; reconecta a los 500 ms.
    await Bun.sleep(150);
    await s.worker.sweep();
    await s.db.execute(sql`DELETE FROM session WHERE user_id = ${owner.id}`);
    // Un candado sobre `session` deja la revalidación de la puesta al día esperando.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    const lock = s.db.transaction(async (tx) => {
      await tx.execute(sql`LOCK TABLE session IN ACCESS EXCLUSIVE MODE`);
      locked();
      await held;
    });
    await isLocked;
    try {
      await s.listening();
      // Un evento con aviso mientras la revalidación espera: su pasada también debe esperar.
      await renameWorkspace(s.db, { actor: owner.actor, workspaceId: ws, name: "Durante" });
      await Bun.sleep(400);
      expect(eventsOf(client.messages)).toEqual([]);
    } finally {
      release();
      await lock;
    }
    expect(await client.closed).toBe(4001);
    expect(eventsOf(client.messages)).toEqual([]);
  });
});
