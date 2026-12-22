// Conexión LISTEN del worker (TRD §7, punto 3, y §8). Un cliente de Postgres propio, fuera del pool,
// que solo avisa: `foco_events` despierta al consumidor del outbox y `foco_credentials` cierra los
// sockets de una sesión revocada. Si la conexión se cae, reconecta con espera exponencial (hasta
// 30 s) y vuelve a avisar `onConnected`: lo que se confirmó mientras no escuchaba no llegó por
// NOTIFY, así que quien escucha debe recomprobar y barrer en ese momento.
import { Client } from "pg";

export const LISTEN_CHANNELS = ["foco_events", "foco_credentials"] as const;
/** Nombre de la conexión LISTEN en `pg_stat_activity` (diagnóstico y tests). */
export const LISTEN_APPLICATION_NAME = "foco-listen";
export type ListenChannel = (typeof LISTEN_CHANNELS)[number];

export interface ListenHandlers {
  /** Al conectar por primera vez y tras cada reconexión, ya escuchando. */
  onConnected: () => void;
  onNotification: (channel: ListenChannel, payload: string) => void;
  /** Conexión perdida o fallida; se reintenta sola. */
  onError: (error: Error) => void;
}

export interface Listener {
  stop(): Promise<void>;
}

const MAX_DELAY_MS = 30_000;
const isListenChannel = (value: string): value is ListenChannel =>
  (LISTEN_CHANNELS as readonly string[]).includes(value);

/** Comprobación de vida de la conexión: una red que corta sin avisar no emite `error` ni `end`. */
const HEALTH_MS = 30_000;
const HEALTH_TIMEOUT_MS = 10_000;

export function listen(
  url: string,
  handlers: ListenHandlers,
  options: { firstDelayMs?: number; healthMs?: number } = {},
): Listener {
  const firstDelay = options.firstDelayMs ?? 500;
  const healthMs = options.healthMs ?? HEALTH_MS;
  let stopped = false;
  let client: Client | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let delay = firstDelay;
  let health: ReturnType<typeof setInterval> | null = null;
  const stopHealth = () => {
    if (health !== null) clearInterval(health);
    health = null;
  };

  const scheduleReconnect = () => {
    if (stopped || retry !== null) return;
    retry = setTimeout(() => {
      retry = null;
      void connect();
    }, delay);
    delay = Math.min(delay * 2, MAX_DELAY_MS);
  };

  const connect = async () => {
    const current = new Client({
      connectionString: url,
      connectionTimeoutMillis: 10_000,
      query_timeout: HEALTH_TIMEOUT_MS,
      keepAlive: true,
      application_name: LISTEN_APPLICATION_NAME,
    });
    client = current;
    let failed = false;
    // Avisos recibidos antes de terminar la puesta en marcha: se entregan después de `onConnected`,
    // para que quien escucha ya haya reaccionado a la reconexión (TRD §8).
    let pending: [ListenChannel, string][] | null = [];
    const fail = (error: Error) => {
      if (failed) return;
      failed = true;
      stopHealth();
      if (!stopped) handlers.onError(error);
      void current.end().catch(() => undefined);
      if (client === current) client = null;
      scheduleReconnect();
    };
    current.on("error", fail);
    current.on("end", () => fail(new Error("conexión LISTEN cerrada")));
    current.on("notification", (message) => {
      if (!isListenChannel(message.channel)) return;
      const note: [ListenChannel, string] = [message.channel, message.payload ?? ""];
      if (pending !== null) pending.push(note);
      else handlers.onNotification(...note);
    });
    try {
      await current.connect();
      for (const channel of LISTEN_CHANNELS) await current.query(`LISTEN ${channel}`);
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    if (stopped) {
      await current.end().catch(() => undefined);
      return;
    }
    delay = firstDelay;
    handlers.onConnected();
    const early = pending;
    pending = null;
    for (const note of early) handlers.onNotification(...note);
    stopHealth();
    health = setInterval(() => {
      current.query("SELECT 1").catch((error: unknown) => {
        fail(error instanceof Error ? error : new Error(String(error)));
      });
    }, healthMs);
  };

  void connect();
  return {
    async stop() {
      stopped = true;
      stopHealth();
      if (retry !== null) clearTimeout(retry);
      const current = client;
      client = null;
      await current?.end().catch(() => undefined);
    },
  };
}
