// Salud de los procesos (TRD §13, D18). Coolify vigila `/api/health?scope=self` en la web (web y
// base) y `/health` en el worker, y no manda tráfico al que falle; `/api/health` agrega ambos para el smoke
// y el README. La respuesta no lleva detalles de errores: solo qué parte falla.
import { sql } from "drizzle-orm";
import { Pool, type QueryConfig } from "pg";
import type { Db } from "./db/client";

export const HEALTH_TIMEOUT_MS = 2_000;

type Check = "ok" | "error";

/** Sonda en curso por base: las comprobaciones que llegan dentro de su plazo la comparten, así
 * que una base colgada no acumula consultas en el pool. Pasado el plazo se lanza otra: una conexión
 * atascada no impide ver que la base se ha recuperado. */
const inFlight = new WeakMap<Db, { probe: Promise<boolean>; until: number }>();

/** `SELECT 1` de la sonda. Con node-postgres lleva su propio `query_timeout`: si la conexión no
 * responde, pg-pool la descarta al vencer en vez de dejarla ocupada (fila 84), y una base colgada
 * mucho rato no agota el pool a golpe de sondas. */
function selectOne(db: Db, timeoutMs: number): Promise<unknown> {
  const client: unknown = (db as { $client?: unknown }).$client;
  if (client instanceof Pool) return poolSelectOne(client, timeoutMs);
  return db.execute(sql`SELECT 1`);
}

/** El plazo cubre también la espera por una conexión: si llega tarde, vuelve al pool sin consultar. */
async function poolSelectOne(pool: Pool, timeoutMs: number): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  const checkout = pool.connect();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  const client = await Promise.race([checkout, late]).finally(() => clearTimeout(timer));
  if (client === null) {
    checkout.then(
      (arrived) => arrived.release(),
      () => {},
    );
    throw new Error("sin conexión libre dentro del plazo");
  }
  // `query_timeout` por consulta: node-postgres lo lee de la configuración de la consulta
  // (lib/client.js), aunque sus tipos solo lo declaran para el cliente. Al vencer, la conexión se
  // devuelve con el error y el pool la descarta.
  const query = {
    text: "SELECT 1",
    query_timeout: Math.max(1, deadline - performance.now()),
  } as QueryConfig;
  try {
    await client.query(query);
  } catch (error) {
    client.release(error instanceof Error ? error : new Error(String(error)));
    throw error;
  }
  client.release();
}

/** `SELECT 1` con tiempo límite: una base que no responde cuenta como caída. */
export async function pingDb(db: Db, timeoutMs = HEALTH_TIMEOUT_MS): Promise<boolean> {
  const shared = inFlight.get(db);
  let probe = shared !== undefined && performance.now() < shared.until ? shared.probe : undefined;
  if (probe === undefined) {
    const entry = {
      until: performance.now() + timeoutMs,
      probe: Promise.resolve()
        .then(() => selectOne(db, timeoutMs))
        .then(
          () => true,
          () => false,
        )
        .finally(() => {
          if (inFlight.get(db) === entry) inFlight.delete(db);
        }),
    };
    inFlight.set(db, entry);
    probe = entry.probe;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([probe, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function pingWorker(workerUrl: string, timeoutMs: number): Promise<boolean> {
  try {
    const response = await fetch(new URL("/health", workerUrl), {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "manual",
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      return false;
    }
    // Un proxy u otro servicio puede contestar 200 a cualquier ruta: solo vale la respuesta del worker.
    const body: unknown = await response.json();
    return (
      typeof body === "object" && body !== null && (body as { status?: unknown }).status === "ok"
    );
  } catch {
    return false;
  }
}

export type HealthScope = "self" | "all";

export interface HealthReport {
  status: 200 | 503;
  body: { status: Check; db: Check; worker?: Check };
}

/** Salud de la web: con `self`, solo su base; si no, también el worker. */
export async function checkHealth(options: {
  db: Db;
  workerUrl: string;
  scope: HealthScope;
  timeoutMs?: number;
}): Promise<HealthReport> {
  const timeoutMs = options.timeoutMs ?? HEALTH_TIMEOUT_MS;
  const [db, worker] = await Promise.all([
    pingDb(options.db, timeoutMs),
    options.scope === "self" ? null : pingWorker(options.workerUrl, timeoutMs),
  ]);
  const healthy = db && worker !== false;
  const body: HealthReport["body"] = { status: healthy ? "ok" : "error", db: db ? "ok" : "error" };
  if (worker !== null) body.worker = worker ? "ok" : "error";
  return { status: healthy ? 200 : 503, body };
}
