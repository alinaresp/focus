// health.503-when-db-down y health.503-when-worker-down (TRD §13, D18), contra el Postgres de
// compose (D29): una base inexistente hace de base caída; un puerto sin nadie, de worker caído.
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Pool } from "pg";
import { createPgTestDb } from "../test/pg";
import { connectDb } from "./db/connect";
import type { Db } from "./db/client";
import { checkHealth, pingDb } from "./health";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
let down: ReturnType<typeof connectDb>;
let worker: ReturnType<typeof Bun.serve>;
let closedPort: number;
beforeAll(async () => {
  db = await createPgTestDb();
  const url = new URL(db.url);
  url.pathname = `/foco_no_existe_${crypto.randomUUID().replaceAll("-", "")}`;
  down = connectDb(url.toString(), { onIdleError: () => {} });
  worker = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => Response.json({ status: "ok" }),
  });
  // Un puerto que estuvo abierto y ya no: nadie escucha en él.
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  closedPort = probe.port!;
  await probe.stop(true);
});
afterAll(async () => {
  await worker.stop(true);
  await down.close();
  await db.close();
});

const workerUp = () => `http://127.0.0.1:${worker.port}`;
const workerDown = () => `http://127.0.0.1:${closedPort}`;

test("todo arriba: 200 en el agregado y en scope=self", async () => {
  expect(await checkHealth({ db, workerUrl: workerUp(), scope: "all" })).toEqual({
    status: 200,
    body: { status: "ok", db: "ok", worker: "ok" },
  });
  expect(await checkHealth({ db, workerUrl: workerUp(), scope: "self" })).toEqual({
    status: 200,
    body: { status: "ok", db: "ok" },
  });
});

test("health.503-when-db-down: 503 en el agregado y en scope=self", async () => {
  expect(await checkHealth({ db: down.db, workerUrl: workerUp(), scope: "all" })).toEqual({
    status: 503,
    body: { status: "error", db: "error", worker: "ok" },
  });
  expect(await checkHealth({ db: down.db, workerUrl: workerUp(), scope: "self" })).toEqual({
    status: 503,
    body: { status: "error", db: "error" },
  });
});

test("health.503-when-worker-down: 503 en el agregado; scope=self sigue en 200", async () => {
  expect(await checkHealth({ db, workerUrl: workerDown(), scope: "all" })).toEqual({
    status: 503,
    body: { status: "error", db: "ok", worker: "error" },
  });
  expect((await checkHealth({ db, workerUrl: workerDown(), scope: "self" })).status).toBe(200);
});

test("un worker que responde con error, otra cosa o no contesta a tiempo cuenta como caído", async () => {
  const failing = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (req) =>
      new URL(req.url).pathname === "/health"
        ? new Response("{}", { status: 503 })
        : new Response(null, { status: 404 }),
  });
  const generic = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response("<html>ok</html>"),
  });
  const hanging = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Promise<Response>(() => {}),
  });
  try {
    for (const target of [failing, generic, hanging]) {
      const report = await checkHealth({
        db,
        workerUrl: `http://127.0.0.1:${target.port}`,
        scope: "all",
        timeoutMs: 300,
      });
      expect(report.body.worker).toBe("error");
      expect(report.status).toBe(503);
    }
  } finally {
    await failing.stop(true);
    await generic.stop(true);
    await hanging.stop(true);
  }
});

test("con la base colgada, las sondas de un mismo plazo comparten una sola consulta", async () => {
  let calls = 0;
  const hung = {
    execute: () => {
      calls++;
      return new Promise(() => {});
    },
  } as unknown as Db;
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => pingDb(hung, 200)));
  expect(results).toEqual([false, false, false, false, false]);
  expect(calls).toBe(1);
  // Pasado el plazo, una sonda nueva: la base puede haberse recuperado con otra conexión.
  expect(await pingDb(hung, 200)).toBe(false);
  expect(calls).toBe(2);
});

/** Proxy hacia el Postgres de compose que puede congelar las conexiones ya abiertas: lo que
 * envían deja de llegar a la base, pero el socket sigue abierto. Las nuevas pasan. */
function freezingProxy(target: URL) {
  interface Link {
    frozen: boolean;
    upstream: { write(data: Uint8Array): number; end(): void } | null;
    pending: Uint8Array[];
  }
  const links = new Set<Link>();
  const server = Bun.listen<Link>({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open(client) {
        const link: Link = { frozen: false, upstream: null, pending: [] };
        client.data = link;
        links.add(link);
        void Bun.connect({
          hostname: target.hostname,
          port: Number(target.port || 5432),
          socket: {
            data: (_upstream, chunk) => void client.write(chunk),
            close: () => void client.end(),
            error: () => void client.end(),
          },
        }).then((upstream) => {
          link.upstream = upstream;
          for (const chunk of link.pending.splice(0)) upstream.write(chunk);
        });
      },
      data(client, chunk) {
        const link = client.data;
        if (link.frozen) return;
        if (link.upstream === null) link.pending.push(new Uint8Array(chunk));
        else link.upstream.write(chunk);
      },
      close(client) {
        links.delete(client.data);
        client.data.upstream?.end();
      },
    },
  });
  return {
    port: server.port,
    freezeOpen: () => {
      for (const link of links) link.frozen = true;
    },
    stop: () => {
      for (const link of links) link.upstream?.end();
      server.stop(true);
    },
  };
}

test("fila 84: una conexión atascada no queda ocupada por la sonda", async () => {
  const target = new URL(db.url);
  const proxy = freezingProxy(target);
  const through = new URL(db.url);
  through.hostname = "127.0.0.1";
  through.port = String(proxy.port);
  const conn = connectDb(through.toString(), { max: 3, onIdleError: () => {} });
  const pool = (conn.db as unknown as { $client: Pool }).$client;
  try {
    // Tres conexiones abiertas e inactivas; después dejan de responder sin cerrarse.
    await Promise.all([1, 2, 3].map(() => pool.query("SELECT pg_sleep(0.05)")));
    expect(pool.idleCount).toBe(3);
    proxy.freezeOpen();
    // Cada sonda, con su plazo vencido, se lleva una conexión atascada y da 503 a tiempo.
    for (let i = 0; i < 3; i++) expect(await pingDb(conn.db as Db, 200)).toBe(false);
    // Las atascadas no siguen en el pool: la siguiente sonda abre otra y la base vuelve a verse.
    expect(await pingDb(conn.db as Db, 2_000)).toBe(true);
    expect(pool.totalCount).toBeLessThanOrEqual(1);
  } finally {
    proxy.stop();
    await conn.close().catch(() => {});
  }
});

test("fila 84: una sonda que espera conexión libre más allá de su plazo no llega a consultar", async () => {
  const conn = connectDb(db.url, { max: 1, onIdleError: () => {} });
  const pool = (conn.db as unknown as { $client: Pool }).$client;
  const probes: string[] = [];
  const wrapped = new WeakSet<object>();
  pool.on("acquire", (client) => {
    if (wrapped.has(client)) return;
    wrapped.add(client);
    const original = client.query.bind(client) as (...args: unknown[]) => unknown;
    (client as unknown as { query: (...args: unknown[]) => unknown }).query = (...args) => {
      const first = args[0];
      const text = typeof first === "string" ? first : (first as { text?: string }).text;
      if (text === "SELECT 1") probes.push(text);
      return original(...args);
    };
  });
  try {
    // La única conexión, ocupada 600 ms: la sonda de 150 ms no la consigue a tiempo.
    const busy = pool.query("SELECT pg_sleep(0.6)");
    await Bun.sleep(50);
    expect(await pingDb(conn.db as Db, 150)).toBe(false);
    await busy;
    await Bun.sleep(100);
    expect(probes).toEqual([]);
    expect(pool.waitingCount).toBe(0);
    // Con la conexión libre, la sonda vuelve a verla.
    expect(await pingDb(conn.db as Db, 2_000)).toBe(true);
    expect(probes).toEqual(["SELECT 1"]);
  } finally {
    await conn.close().catch(() => {});
  }
});
