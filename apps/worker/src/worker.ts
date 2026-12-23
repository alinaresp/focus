// Servidor de tiempo real (TRD §7–§8): WebSocket en `WS_PATH` con la cookie de sesión de Better
// Auth y `Origin` = `APP_URL`; la conexión LISTEN que despierta al consumidor del outbox y avisa de
// sesiones revocadas; el barrido cada 30 s (outbox, credenciales y sesiones de foco que llegaron a
// cero sin que ningún job las cerrara) por si se pierde un aviso; y
// `GET /health` (base alcanzable) para Coolify (TRD §13, D18).
import {
  type Auth,
  completeFocus,
  type createLogger,
  type Db,
  drainOutbox,
  errorDiagnostics,
  type Jobs,
  type Listener,
  listen,
  liveSessions,
  overdueFocus,
  pingDb,
  socketSession,
} from "@foco/core";
import { CLOSE_CODES, MAX_CLIENT_MESSAGE_BYTES } from "@foco/core/realtime-protocol";
import { deliver, recheck } from "./delivery";
import { createHub, type Socket, type SocketData } from "./hub";
import { isIdle, newLimits } from "./limits";
import { handleMessage, receive } from "./messages";
import { createPresence } from "./presence";

export interface WorkerOptions {
  db: Db;
  auth: Auth;
  /** APP_URL: el único `Origin` aceptado. */
  appUrl: string;
  wsPath: string;
  port: number;
  hostname?: string;
  log: ReturnType<typeof createLogger>;
  /** Para la conexión LISTEN; `null` sin ella (tests de avisos perdidos). */
  listenUrl: string | null;
  /** Barrido de outbox y credenciales; 30 s (TRD §7–§8). */
  sweepMs?: number;
  /** Encola los jobs del evento en la transacción del outbox (`Jobs.enqueueEvent`). La cola la
   * arranca y la para quien crea el worker, después de `stop()`. */
  enqueue: Jobs["enqueueEvent"];
}

export interface Worker {
  port: number;
  stop(): Promise<void>;
  /** Una pasada del consumidor del outbox (sin solaparse con otra). */
  drain(): Promise<void>;
  /** Revalida las sesiones de todos los sockets: cierra con 4001 las revocadas o caducadas. */
  sweepCredentials(): Promise<void>;
  /** Cierra con 4002 los sockets que llevan `IDLE_TIMEOUT_MS` sin `ping` (reloj simulado en los
   * tests). */
  closeIdle(nowMs?: number): void;
  /** Recomprueba todas las suscripciones abiertas. */
  recheckAll(): Promise<void>;
  /** Una pasada del barrido periódico (reloj simulado en los tests). */
  sweep(): Promise<void>;
}

/** setTimeout no admite más de 2^31−1 ms; una espera más larga se reprograma al cumplirse. */
const MAX_TIMER_MS = 2_147_483_647;

/** El consumidor del outbox retiene una conexión mientras `core` decide los destinatarios con otra:
 * con una sola, la entrega se atasca (fila 82 del plan de F0). */
export const MIN_POOL_SIZE = 2;

export function startWorker(options: WorkerOptions): Worker {
  const { db, log } = options;
  const poolMax = (db as { $client?: { options?: { max?: number } } }).$client?.options?.max;
  if (poolMax !== undefined && poolMax < MIN_POOL_SIZE) {
    throw new Error(
      `el pool del worker necesita al menos ${MIN_POOL_SIZE} conexiones (tiene ${poolMax})`,
    );
  }
  // Sin mensajes: un error de la base lleva los parámetros de la consulta (un token de sesión, por
  // ejemplo) y el logger no los reconoce como secretos (ESTANDARES §5).
  const diagnose = (error: unknown) => errorDiagnostics(error, { messages: false });
  const report = (what: string) => (error: unknown) => log.error({ error: diagnose(error) }, what);

  /** Comprueba la caducidad de una sesión; si la base no responde, cierra sus sockets (1011): el
   * cliente reconecta y el handshake la revalida, en vez de quedar abierto sin temporizador. */
  const expiryCheck = (sessionId: string) =>
    void checkExpiry(sessionId).catch((error: unknown) => {
      log.error({ error: diagnose(error) }, "no se pudo comprobar la caducidad de una sesión");
      for (const ws of hub.socketsOfSession(sessionId)) {
        hub.remove(ws);
        ws.close(1011, "retry");
      }
    });
  const presence = createPresence({
    db,
    hub: () => hub,
    gateOpen: () => gateOpen(),
    epoch: () => generation,
    onError: report("presencia"),
  });
  const hub = createHub((ws) => expiryCheck(ws.data.sessionId), presence.changed);
  const ctx = { db, hub, gateOpen: () => gateOpen(), epoch: () => generation };

  const schedule = (ws: Socket) => {
    if (ws.data.expiry !== null) clearTimeout(ws.data.expiry);
    const wait = Math.min(Math.max(ws.data.expiresAtMs - Date.now(), 0), MAX_TIMER_MS);
    ws.data.expiry = setTimeout(() => {
      ws.data.expiry = null;
      expiryCheck(ws.data.sessionId);
    }, wait);
  };

  /** Pone al día la caducidad de esas sesiones con la base, o cierra las que ya no viven. */
  const refreshSessions = async (sessionIds: readonly string[]) => {
    // Desde antes de preguntar: la latencia de la consulta no alarga la sesión.
    const asked = Date.now();
    const live = await liveSessions(db, sessionIds);
    for (const sessionId of sessionIds) {
      const remainingMs = live.get(sessionId);
      if (remainingMs === undefined) {
        hub.closeSession(sessionId);
        continue;
      }
      // Lo que le queda según la base, contado con el reloj del worker.
      const deadline = asked + remainingMs;
      for (const ws of hub.socketsOfSession(sessionId)) {
        ws.data.expiresAtMs = deadline;
        schedule(ws);
        // Respuestas retenidas por esa caducidad (`subscribed`, `unsubscribed`…), en su orden.
        const held = ws.data.held.splice(0);
        for (const message of held) {
          // Una lista de presencia ya es vieja, y quien la espera pudo perder el canal: se rehace.
          if (message.t === "presence") presence.changed(message.channel);
          else hub.send(ws, message);
        }
        // La sesión se había renovado sin que el worker lo supiera y se descartó algún evento: el
        // cliente recarga esos canales en vez de quedarse sin él.
        if (ws.data.missed) {
          ws.data.missed = false;
          for (const channel of ws.data.channels) hub.send(ws, { t: "resync", channel });
        }
      }
    }
  };
  const checkExpiry = (sessionId: string) => refreshSessions([sessionId]);
  const sweepCredentials = () => refreshSessions(hub.sessionIds());
  const recheckAll = () => recheck(ctx, hub.all());

  // Compuerta de entrega (TRD §8): se cierra al arrancar y en cuanto se pierde LISTEN, y se abre
  // cuando una puesta al día (suscripciones y credenciales) termina sin otra caída por medio: la de
  // la reconexión o, si LISTEN sigue caído, la del barrido periódico (un aviso perdido retrasa el
  // cierre como mucho 30 s). Cada entrega decide y envía dentro de una misma época abierta.
  let gate: { opened: Promise<void>; open: () => void } | null = null;
  let generation = 0;
  let stopped = false;
  const closeGate = () => {
    generation++;
    if (gate !== null) return;
    let open!: () => void;
    const opened = new Promise<void>((resolve) => (open = resolve));
    gate = { opened, open };
  };
  const openGate = () => {
    const current = gate;
    gate = null;
    current?.open();
  };
  const gateOpen = async () => {
    while (gate !== null) await gate.opened;
    // Al parar, la pasada en curso se deshace: sus eventos se entregan al volver a arrancar.
    if (stopped) throw new Error("worker parado");
    return generation;
  };
  closeGate();

  let running: Promise<void> | null = null;
  let again = false;
  const drain = (): Promise<void> => {
    if (running !== null) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await drainOutbox(db, (event) => deliver(ctx, event), {
          onInvalid: (eventId, problem) =>
            log.error({ eventId, problem }, "evento del outbox que no valida"),
          enqueue: options.enqueue,
        });
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  };

  /** Cierra las sesiones de foco que llegaron a cero y no tienen job (TRD §11). Si a la vez corre su
   * job, solo una de las dos la cierra. */
  let closing = false;
  const closeOverdue = async () => {
    if (closing) return;
    closing = true;
    try {
      for (const timer of await overdueFocus(db, undefined)) {
        if (stopped) return;
        await completeFocus(db, timer).catch(report("cerrar una sesión de foco vencida"));
      }
    } finally {
      closing = false;
    }
  };

  /** Al arrancar, al recuperar LISTEN y en cada barrido: lo confirmado sin aviso no llegó por
   * NOTIFY. Si las comprobaciones fallan, se cierran todos los sockets y cada cliente vuelve a pasar
   * por el handshake; así la compuerta puede abrirse sin dejar a nadie sin revalidar. */
  const catchUp = async () => {
    const started = generation;
    try {
      await recheckAll();
      await sweepCredentials();
    } catch (error) {
      log.error({ error: diagnose(error) }, "puesta al día fallida: se cierran todos los sockets");
      for (const ws of hub.all()) {
        hub.remove(ws);
        ws.close(1011, "retry");
      }
    }
    // Otra caída durante las comprobaciones: la abrirá la siguiente puesta al día.
    if (started === generation) openGate();
    // A la vez: una cuenta ocupada no retrasa la entrega de los demás eventos.
    await Promise.all([drain(), closeOverdue().catch(report("sesiones de foco vencidas"))]);
  };

  const server = Bun.serve<SocketData>({
    port: options.port,
    ...(options.hostname === undefined ? {} : { hostname: options.hostname }),
    async fetch(request, srv) {
      const url = new URL(request.url);
      const upgrade = request.headers.get("upgrade")?.toLowerCase();
      // Solo la base: la conexión LISTEN se recupera sola y su caída no debe reiniciar el proceso.
      if (url.pathname === "/health" && upgrade !== "websocket") {
        if (request.method !== "GET") return new Response(null, { status: 405 });
        const ok = await pingDb(db);
        return Response.json({ status: ok ? "ok" : "error" }, { status: ok ? 200 : 503 });
      }
      if (url.pathname !== options.wsPath) return new Response(null, { status: 404 });
      if (upgrade !== "websocket") {
        return new Response(null, { status: 426, headers: { upgrade: "websocket" } });
      }
      if (request.headers.get("origin") !== options.appUrl) {
        return new Response(null, { status: 403 });
      }
      // Sin cookie no hay sesión: los tokens (mensaje `auth`) llegan en F2.
      if ((request.headers.get("cookie") ?? "") === "") return new Response(null, { status: 401 });
      let found;
      try {
        found = await socketSession(options.auth, request.headers);
      } catch (error) {
        log.error({ error: diagnose(error) }, "no se pudo leer la sesión del socket");
        return new Response(null, { status: 503 });
      }
      if (found === null) return new Response(null, { status: 401 });
      const upgraded = srv.upgrade(request, {
        data: {
          ...found,
          channels: new Set<string>(),
          viewing: new Set<string>(),
          expiry: null,
          queue: Promise.resolve(),
          missed: false,
          held: [],
          limits: newLimits(Date.now()),
        },
      });
      return upgraded ? undefined : new Response(null, { status: 400 });
    },
    websocket: {
      data: {} as SocketData,
      maxPayloadLength: MAX_CLIENT_MESSAGE_BYTES,
      open(ws) {
        hub.add(ws);
        // Se revalida ya registrado: una revocación entre la lectura del handshake y este punto
        // no encontró el socket en el hub; esta lectura sí la ve. Los mensajes del cliente esperan
        // a que termine (van en la misma cola).
        ws.data.queue = refreshSessions([ws.data.sessionId]).then(
          () => {
            if (hub.has(ws)) hub.send(ws, { t: "ready" });
          },
          (error: unknown) => {
            log.error({ error: diagnose(error) }, "no se pudo revalidar la sesión del socket");
            hub.remove(ws);
            ws.close(1011, "error");
          },
        );
      },
      message(ws, raw) {
        const message = receive(hub, ws, raw);
        if (message === null) return;
        ws.data.queue = ws.data.queue
          .then(() => (hub.has(ws) ? handleMessage(ctx, ws, message) : undefined))
          .catch((error: unknown) => {
            log.error({ error: diagnose(error) }, "mensaje del socket");
            ws.close(1011, "error");
          });
      },
      close(ws) {
        hub.remove(ws);
      },
    },
  });

  const listener: Listener | null =
    options.listenUrl === null
      ? null
      : listen(options.listenUrl, {
          onConnected: () => {
            // Cerrada otra vez aunque un barrido la reabriera durante la caída: solo esta puesta al
            // día cubre lo revocado hasta ahora.
            closeGate();
            void catchUp().catch(report("puesta al día tras LISTEN"));
          },
          onNotification: (channel, payload) => {
            if (channel === "foco_events") void drain().catch(report("consumidor del outbox"));
            else hub.closeSession(payload);
          },
          onError: (error) => {
            closeGate();
            log.warn({ error: diagnose(error) }, "conexión LISTEN perdida; reintentando");
          },
        });
  if (listener === null) void catchUp().catch(report("puesta al día al arrancar"));

  // El barrido es una puesta al día completa: primero suscripciones y credenciales, después el
  // outbox. Así también entrega (y reabre la compuerta) aunque LISTEN siga caído.
  const sweep = setInterval(() => {
    void catchUp().catch(report("barrido periódico"));
  }, options.sweepMs ?? 30_000);
  const closeIdle = (nowMs = Date.now()) => {
    for (const ws of hub.all()) {
      if (!isIdle(ws.data.limits, nowMs)) continue;
      hub.remove(ws);
      ws.close(CLOSE_CODES.idle, "idle");
    }
  };
  const idle = setInterval(() => closeIdle(), 1_000);

  return {
    port: server.port ?? options.port,
    drain,
    sweepCredentials,
    closeIdle,
    recheckAll,
    sweep: catchUp,
    async stop() {
      stopped = true;
      presence.stop();
      clearInterval(sweep);
      clearInterval(idle);
      openGate();
      await listener?.stop();
      for (const ws of hub.all()) {
        hub.remove(ws);
        ws.close(1001, "shutdown");
      }
      await server.stop(true);
      await running?.catch(() => undefined);
    },
  };
}

export { CLOSE_CODES };
