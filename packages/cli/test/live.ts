// El CLI contra una instancia entera: Postgres, el worker de verdad y, delante, un solo origen que
// sirve la API y pasa `/ws` al worker, como el proxy de producción (TRD §13). El proxy apunta lo que
// el CLI manda por el socket y lo que recibe, y permite cortar la conexión.
import { createLogger } from "@foco/core";
import type { ClientMessage, ServerMessage } from "@foco/core/realtime-protocol";
import { startWorker } from "../../../apps/worker/src/worker";
import { createTestAuth } from "../../core/test/auth";
import type { TestDb } from "../../core/test/db";
import { createPgTestDb } from "../../core/test/pg";
import { type Io, sleep } from "../src/io";
import { setUp, URL_FOCO } from "./support";

export interface Connection {
  /** Cabeceras con las que se pidió el socket, y la ruta con su consulta. */
  headers: Headers;
  url: string;
  sent: ClientMessage[];
  received: ServerMessage[];
  /** Cuándo llegó cada uno. */
  receivedAt: number[];
}

interface Data {
  connection: Connection;
  upstream: WebSocket;
  /** Lo que llega antes de que el worker haya abierto. */
  pending: string[];
}

export async function setUpLive() {
  const db = await createPgTestDb({ max: 10 });
  // El tipo de `setUp` es el de PGlite; por dentro usa la misma interfaz.
  const s = await setUp({ db: db as unknown as TestDb });
  const worker = startWorker({
    db,
    auth: createTestAuth(db).auth,
    appUrl: URL_FOCO,
    wsPath: "/ws",
    port: 0,
    hostname: "127.0.0.1",
    log: createLogger({ service: "test", level: "silent" }),
    listenUrl: db.url,
    sweepMs: 3_600_000,
    enqueue: async () => {},
  });

  const connections: Connection[] = [];
  const sockets = new Set<Bun.ServerWebSocket<Data>>();
  let down = false;
  const proxy = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request, server) {
      if (new URL(request.url).pathname !== "/ws") return s.handler(request);
      if (down) return new Response(null, { status: 503 });
      const connection: Connection = {
        headers: new Headers(request.headers),
        url: request.url,
        sent: [],
        received: [],
        receivedAt: [],
      };
      const headers: Record<string, string> = {};
      for (const name of ["cookie", "origin"]) {
        const value = request.headers.get(name);
        if (value !== null) headers[name] = value;
      }
      const upstream = new WebSocket(`ws://127.0.0.1:${worker.port}/ws`, { headers });
      const data: Data = { connection, upstream, pending: [] };
      if (server.upgrade(request, { data })) {
        connections.push(connection);
        return undefined;
      }
      upstream.close();
      return new Response(null, { status: 400 });
    },
    websocket: {
      data: {} as Data,
      open(ws) {
        sockets.add(ws);
        const { upstream, pending, connection } = ws.data;
        const flush = () => {
          for (const message of pending.splice(0)) upstream.send(message);
        };
        upstream.addEventListener("open", flush);
        upstream.addEventListener("message", (event) => {
          connection.received.push(JSON.parse(String(event.data)) as ServerMessage);
          connection.receivedAt.push(performance.now());
          ws.send(String(event.data));
        });
        upstream.addEventListener("close", (event) => {
          if (sockets.has(ws)) ws.close(event.code === 1005 ? 1000 : event.code, event.reason);
        });
        if (upstream.readyState === WebSocket.OPEN) flush();
      },
      message(ws, message) {
        const text = String(message);
        ws.data.connection.sent.push(JSON.parse(text) as ClientMessage);
        if (ws.data.upstream.readyState === WebSocket.OPEN) ws.data.upstream.send(text);
        else ws.data.pending.push(text);
      },
      close(ws) {
        sockets.delete(ws);
        ws.data.upstream.close();
      },
    },
  });
  const url = `http://127.0.0.1:${proxy.port}`;

  /** Un equipo con su token en variables, contra esta instancia y con esperas de verdad. */
  async function at(who: Parameters<typeof s.issue>[0], options: Partial<Io> = {}) {
    const issued = await s.issue(who);
    const env = { FOCO_URL: url, FOCO_TOKEN: issued.value, FOCO_WORKSPACE: "FOC" };
    /** Sus peticiones en marcha y cuándo acabó la última. */
    let asking = 0;
    let askedAt = 0;
    const asked: { path: string; at: number }[] = [];
    const fetch: Io["fetch"] = async (request) => {
      asking += 1;
      asked.push({ path: new URL(request.url).pathname, at: performance.now() });
      try {
        return await s.handler(request);
      } finally {
        asking -= 1;
        askedAt = performance.now();
      }
    };
    return {
      ...s.machine({ env, sleep, fetch, ...options }),
      /** No pregunta nada a la API desde hace `ms`. */
      quiet: (ms: number) => asking === 0 && performance.now() - askedAt > ms,
      /** Lo que ha pedido a la API, en orden. */
      asked,
      env,
      value: issued.value,
      tokenId: issued.token.tokenId,
    };
  }

  return {
    ...s,
    db,
    url,
    at,
    connections,
    /** Corta los sockets y no deja abrir otros hasta `restore`. */
    cut() {
      down = true;
      for (const ws of sockets) ws.close(1012, "restart");
    },
    restore() {
      down = false;
    },
    tearDown: async () => {
      await proxy.stop(true);
      await worker.stop();
      await s.tearDown();
    },
  };
}
