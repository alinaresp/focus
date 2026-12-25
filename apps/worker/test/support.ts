// Apoyo de los tests del worker: Postgres real (base efímera), pg-boss real sobre ella, Better Auth
// real, workspaces con sus personas y un cliente WebSocket que guarda lo que recibe.
import { sql } from "drizzle-orm";
import { type Actor, createJobs, createLogger, EVENT_PROCESS } from "@foco/core";
import type { ServerMessage } from "@foco/core/realtime-protocol";
import { APP_URL, createTestAuth } from "../../../packages/core/test/auth";
import { addGrantableResources } from "../../../packages/core/test/work";
import { createPgTestDb } from "../../../packages/core/test/pg";
import { handleJobs } from "../src/jobs";
import { startWorker, type Worker } from "../src/worker";

export { APP_URL };
export type PgDb = Awaited<ReturnType<typeof createPgTestDb>>;

const rows = <T>(result: unknown) => (result as { rows: T[] }).rows;

export async function setUp(options: {
  listen: boolean;
  authTimeoutMs?: number;
  purgeMs?: number;
  maxSocketsPerAccount?: number;
}) {
  // Holgura para tests que retienen conexiones (un candado abierto, una pasada esperando).
  const db = await createPgTestDb({ max: 10 });
  const t = createTestAuth(db);
  const log = createLogger({ service: "worker", level: "silent" });
  const jobs = createJobs(db.url, { log });
  await jobs.start();
  await handleJobs(jobs, { db, log });
  const worker = startWorker({
    db,
    auth: t.auth,
    appUrl: APP_URL,
    wsPath: "/ws",
    port: 0,
    hostname: "127.0.0.1",
    log,
    listenUrl: options.listen ? db.url : null,
    // El barrido periódico no interviene: los tests lo llaman (reloj simulado) o prueban el aviso.
    sweepMs: 3_600_000,
    ...(options.authTimeoutMs === undefined ? {} : { authTimeoutMs: options.authTimeoutMs }),
    ...(options.purgeMs === undefined ? {} : { purgeMs: options.purgeMs }),
    ...(options.maxSocketsPerAccount === undefined
      ? {}
      : { maxSocketsPerAccount: options.maxSocketsPerAccount }),
    enqueue: jobs.enqueueEvent,
  });
  const url = `ws://127.0.0.1:${worker.port}/ws`;

  /** Cuenta verificada con sesión: su id y sus cookies (la cacheada de Better Auth incluida). */
  async function account(email: string) {
    const cookies = await t.signedIn(email);
    const [row] = rows<{ id: string }>(
      await db.execute(sql`SELECT id FROM "user" WHERE email = ${email}`),
    );
    return { id: row!.id, cookies, actor: session(row!.id) };
  }

  /** Workspace con su owner y sus personas, en una transacción (la base exige el owner). Un guest
   * recibe un grant de vista sobre un proyecto de prueba. */
  function workspace(key: string, owner: string, people: [string, "admin" | "member" | "guest"][]) {
    return db.transaction(async (tx) => {
      const [row] = rows<{ id: string }>(
        await tx.execute(sql`INSERT INTO organization (name, slug, key)
                             VALUES (${key}, ${key.toLowerCase()}, ${key}) RETURNING id`),
      );
      const id = row!.id;
      await tx.execute(sql`INSERT INTO member (organization_id, user_id, role)
                           VALUES (${id}, ${owner}, 'owner')`);
      for (const [userId, role] of people) {
        await tx.execute(sql`INSERT INTO member (organization_id, user_id, role)
                             VALUES (${id}, ${userId}, ${role})`);
      }
      return id;
    });
  }

  async function grantView(workspaceId: string, userId: string, grantedBy: string) {
    const project = crypto.randomUUID();
    await addGrantableResources(db, [
      { resourceType: "project", resourceId: project, workspaceId },
    ]);
    await db.execute(sql`INSERT INTO grants (user_id, workspace_id, resource_type, resource_id,
                         level, granted_by)
                         VALUES (${userId}, ${workspaceId}, 'project', ${project}, 'view',
                         ${grantedBy})`);
  }

  /** Espera a que la conexión LISTEN del worker esté escuchando. */
  async function listening() {
    await until(async () => {
      const [row] = rows<{ n: number }>(
        await db.execute(sql`SELECT count(*)::int AS n FROM pg_stat_activity
                             WHERE datname = current_database() AND application_name = 'foco-listen'`),
      );
      return (row?.n ?? 0) > 0;
    });
  }

  /** Jobs `event.process` encolados para un evento, en cualquier estado. */
  async function enqueued(eventId: string) {
    const [row] = rows<{ n: number }>(
      await db.execute(sql`SELECT count(*)::int AS n FROM pgboss.job
                           WHERE name = ${EVENT_PROCESS} AND data->>'eventId' = ${eventId}`),
    );
    return row!.n;
  }

  async function tearDown() {
    await worker.stop();
    await jobs.stop();
    await db.close();
  }

  return { db, t, worker, url, account, workspace, grantView, listening, enqueued, tearDown };
}

export const session = (userId: string): Actor => ({
  via: "session",
  userId,
  activeWorkspaceId: null,
});

export async function until(check: () => boolean | Promise<boolean>, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("no se cumplió a tiempo");
    await Bun.sleep(10);
  }
}

export interface Client {
  messages: ServerMessage[];
  /** Código de cierre, cuando se cierre. */
  closed: Promise<number>;
  send(message: unknown): void;
  /** Espera un mensaje que cumpla `match` y lo devuelve. */
  waitFor(match: (message: ServerMessage) => boolean): Promise<ServerMessage>;
  sub(channel: string): Promise<ServerMessage>;
  close(): void;
}

/** Un socket recién abierto, sin esperar a `ready`. Sin cabeceras, como los abre el CLI. */
export async function open(url: string, headers: Record<string, string> = {}): Promise<Client> {
  // Bun permite cabeceras en el handshake, como las que pone el navegador (cookie y Origin).
  const ws = new WebSocket(url, { headers });
  const messages: ServerMessage[] = [];
  const closed = new Promise<number>((resolve) =>
    ws.addEventListener("close", (e) => resolve(e.code)),
  );
  ws.addEventListener("message", (e) => messages.push(JSON.parse(String(e.data)) as ServerMessage));
  const client: Client = {
    messages,
    closed,
    send: (message) =>
      ws.send(
        typeof message === "string" || message instanceof Uint8Array
          ? message
          : JSON.stringify(message),
      ),
    async waitFor(match) {
      await until(() => messages.some(match));
      return messages.find(match)!;
    },
    sub(channel) {
      client.send({ t: "sub", channel });
      return client.waitFor(
        (m) => (m.t === "subscribed" || m.t === "error") && m.channel === channel,
      );
    },
    close: () => ws.close(),
  };
  await Promise.race([new Promise((resolve) => ws.addEventListener("open", resolve)), closed]);
  return client;
}

export async function connect(url: string, cookies: string[], origin = APP_URL): Promise<Client> {
  const client = await open(url, { cookie: cookies.join("; "), origin });
  // Un handshake rechazado cierra sin llegar a `ready`.
  const ready = client.waitFor((m) => m.t === "ready");
  const outcome = await Promise.race([ready, client.closed]);
  if (typeof outcome === "number") throw new Error(`socket cerrado antes de ready (${outcome})`);
  return client;
}

/** Estado HTTP con que el worker responde a un handshake (sin llegar a abrir el socket). */
export async function handshake(
  port: number,
  path: string,
  headers: Record<string, string>,
): Promise<number> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    headers: {
      upgrade: "websocket",
      connection: "Upgrade",
      // Nonce aleatorio de 16 bytes en base64, como el del navegador (RFC 6455).
      "sec-websocket-key": Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString(
        "base64",
      ),
      "sec-websocket-version": "13",
      ...headers,
    },
  });
  return response.status;
}

export type { Worker };
