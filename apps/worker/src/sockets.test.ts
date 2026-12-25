// Lo que puede ocupar una cuenta en el worker (TRD §8): cuántos sockets abre y cuánto se guarda para
// uno que no lee.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { connect as connectTcp } from "node:net";
import { issueToken } from "../../../packages/core/test/tokens";
import { APP_URL, connect, open, setUp, until } from "../test/support";
import { createHub, type Socket, type SocketData } from "./hub";
import { MAX_BUFFERED_BYTES, newLimits } from "./limits";
import { SOCKET_LIMITS } from "./worker";

let s: Awaited<ReturnType<typeof setUp>>;
beforeAll(async () => {
  s = await setUp({ listen: false, maxSocketsPerAccount: 3 });
});
afterAll(() => s.tearDown());

test("ws.sockets-per-account: pasado el tope se cierra el nuevo; los demás y otras cuentas siguen", async () => {
  const ana = await s.account("ana@foco.test");
  const bea = await s.account("bea@foco.test");
  const { value } = await issueToken(s.db, {
    actor: ana.actor,
    name: "cli",
    scopes: ["read"],
    expiresInDays: null,
  });
  const first = await connect(s.url, ana.cookies);
  const others = [await connect(s.url, ana.cookies), await connect(s.url, ana.cookies)];
  // Con otra credencial, la misma cuenta: da igual la web que el CLI.
  const web = await open(s.url, { cookie: ana.cookies.join("; "), origin: APP_URL });
  expect(await web.closed).toBe(1013);
  const cli = await open(s.url);
  cli.send({ t: "auth", token: value });
  expect(await cli.closed).toBe(1013);
  const channel = `user:${ana.id}`;
  for (const client of [first, ...others]) {
    expect(await client.sub(channel)).toEqual({ t: "subscribed", channel });
  }
  const free = await connect(s.url, bea.cookies);
  // Al cerrar uno, cabe otro.
  first.close();
  await first.closed;
  await until(async () => {
    const again = await connect(s.url, ana.cookies).catch(() => null);
    if (again !== null) others.push(again);
    return again !== null;
  });
  for (const client of [...others, free]) client.close();
});

test("ws.slow-reader-closed: a quien no lee se le guarda hasta el tope y se corta", async () => {
  const hub = createHub(() => undefined);
  let socket: Socket | null = null;
  let closed = false;
  const server = Bun.serve<SocketData>({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request, srv) =>
      srv.upgrade(request, {
        data: {
          credentialId: "s",
          userId: "u",
          expiresAtMs: Infinity,
          awaitingAuth: null,
          expiry: null,
          channels: new Set<string>(),
          viewing: new Set<string>(),
          held: [],
          limits: newLimits(0),
        } as unknown as SocketData,
      })
        ? undefined
        : new Response(null, { status: 400 }),
    websocket: {
      data: {} as SocketData,
      ...SOCKET_LIMITS,
      open(ws) {
        hub.add(ws);
        socket = ws;
      },
      message: () => undefined,
      close: () => void (closed = true),
    },
  });
  // Un cliente que completa el handshake y no vuelve a leer.
  const client = connectTcp(server.port!, "127.0.0.1");
  client.on("error", () => undefined);
  client.write(
    [
      "GET / HTTP/1.1",
      "Host: 127.0.0.1",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Key: ${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64")}`,
      "Sec-WebSocket-Version: 13",
      "",
      "",
    ].join("\r\n"),
  );
  client.pause();
  try {
    await until(() => socket !== null);
    const ws = socket as unknown as Socket;
    const message = { t: "error", code: "not_found", channel: "x".repeat(64 * 1024) } as const;
    let most = 0;
    let sent = 0;
    // Los búferes del sistema se llevan los primeros megas. El que cruza el tope ya lo corta: uno que
    // sigue abierto no guarda más.
    while (hub.send(ws, message) && sent < 1_000) {
      sent += 1;
      most = Math.max(most, ws.getBufferedAmount());
    }
    expect(sent).toBeLessThan(1_000);
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(MAX_BUFFERED_BYTES);
    expect(hub.has(ws)).toBe(false);
    // Sin esperar a que lea lo que tenía pendiente.
    await until(() => closed, 2_000);
  } finally {
    client.destroy();
    await server.stop(true);
  }
});
